// The one write path. Every change to the data goes through a `Tx`:
// it builds the row changes and their change-log rows as one batch,
// and it knows which tables the batch touches so the right queries run again.

import type { Db, SqlValue, Stmt } from './driver';

export type Row = Record<string, SqlValue | undefined>;

/**
 * The ID of the space that is open, as SQL. `items` is a view of that space: every question
 * that reads `items` stays inside it. A question about every space reads `all_items`.
 */
export const OPEN_SPACE = `(SELECT value FROM meta WHERE key = 'space')`;

/** A view cannot be written to. A row of `items` is written to the table behind the view. */
const real = (table: string): string => (table === 'items' ? 'all_items' : table);

const NAME = /^[a-z_][a-z0-9_]*$/;
function ident(name: string): string {
	// Table and column names come from code, never from typed text. This guards against mistakes.
	if (!NAME.test(name)) throw new Error(`Not a valid SQL name: ${name}`);
	return name;
}

export class Tx {
	readonly stmts: Stmt[] = [];
	readonly tables = new Set<string>();
	private touched = new Map<string, number>();
	/** The time written on the changes that follow. Seed data sets this to the past. */
	at: number;

	constructor(
		private deviceId: string,
		at: number = Date.now()
	) {
		this.at = at;
	}

	/** Adds a row. `itemId` is the item the row belongs to, for the change log. */
	insert(table: string, row: Row, itemId: string | null, rowId?: string): this {
		const cols = Object.keys(row).filter((c) => row[c] !== undefined);
		const values = cols.map((c) => row[c] as SqlValue);
		// A new item goes into the space that is open, unless it names another.
		const here = table === 'items' && row.space_id === undefined;
		const names = cols.map(ident).join(', ') + (here ? ', space_id' : '');
		const marks = cols.map(() => '?').join(', ') + (here ? `, ${OPEN_SPACE}` : '');
		this.stmts.push({
			sql: `INSERT INTO ${real(ident(table))} (${names}) VALUES (${marks})`,
			params: values
		});
		this.tables.add(table);
		this.log(
			table,
			rowId ?? String(row.id ?? row.item_id ?? ''),
			itemId,
			'insert',
			null,
			clean(row, cols),
			// The log says which space it went into, as it does for every other field.
			here ? `json_set(?, '$.space_id', ${OPEN_SPACE})` : '?'
		);
		if (itemId && table !== 'items') this.touched.set(itemId, this.at);
		return this;
	}

	/** Changes fields of the rows matched by `where`. One change-log row for each field. */
	update(table: string, where: Row, patch: Row, itemId: string | null, rowId?: string): this {
		const cols = Object.keys(patch).filter((c) => patch[c] !== undefined);
		if (cols.length === 0) return this;
		const keys = Object.keys(where);
		const set = cols.map((c) => `${ident(c)} = ?`);
		const params = cols.map((c) => patch[c] as SqlValue);
		if (table === 'items' && !cols.includes('updated_at')) {
			set.push('updated_at = ?');
			params.push(this.at);
		}
		this.stmts.push({
			sql: `UPDATE ${real(ident(table))} SET ${set.join(', ')} WHERE ${keys.map((k) => `${ident(k)} = ?`).join(' AND ')}`,
			params: [...params, ...keys.map((k) => where[k] as SqlValue)]
		});
		this.tables.add(table);
		const id = rowId ?? keys.map((k) => String(where[k])).join('/');
		for (const c of cols) this.log(table, id, itemId, 'update', c, patch[c]);
		if (itemId && table !== 'items') this.touched.set(itemId, this.at);
		return this;
	}

	/** Adds a row, or changes it if a row with the same key exists. */
	upsert(table: string, key: Row, rest: Row, itemId: string | null): this {
		const keyCols = Object.keys(key);
		const restCols = Object.keys(rest).filter((c) => rest[c] !== undefined);
		const cols = [...keyCols, ...restCols];
		this.stmts.push({
			sql:
				`INSERT INTO ${real(ident(table))} (${cols.map(ident).join(', ')}) VALUES (${cols.map(() => '?').join(', ')}) ` +
				`ON CONFLICT (${keyCols.map(ident).join(', ')}) DO UPDATE SET ${restCols.map((c) => `${ident(c)} = excluded.${ident(c)}`).join(', ')}`,
			params: [
				...keyCols.map((k) => key[k] as SqlValue),
				...restCols.map((c) => rest[c] as SqlValue)
			]
		});
		this.tables.add(table);
		const id = keyCols.map((k) => String(key[k])).join('/');
		for (const c of restCols) this.log(table, id, itemId, 'update', c, rest[c]);
		if (itemId) this.touched.set(itemId, this.at);
		return this;
	}

	/** A statement that the helpers above cannot express. It is not logged. */
	raw(sql: string, params: SqlValue[], tables: string[]): this {
		this.stmts.push({ sql, params });
		for (const t of tables) this.tables.add(t);
		return this;
	}

	private log(
		table: string,
		rowId: string,
		itemId: string | null,
		op: 'insert' | 'update',
		col: string | null,
		value: unknown,
		valueSql = '?'
	): void {
		this.stmts.push({
			sql: `INSERT INTO change_log (item_id, tbl, row_id, op, col, value, at, device_id) VALUES (?, ?, ?, ?, ?, ${valueSql}, ?, ?)`,
			params: [itemId, table, rowId, op, col, JSON.stringify(value ?? null), this.at, this.deviceId]
		});
		this.tables.add('change_log');
	}

	async commit(db: Db): Promise<void> {
		// A change to a to-do's time or tags is also a change to the item.
		for (const [itemId, at] of this.touched) {
			this.stmts.push({
				sql: 'UPDATE all_items SET updated_at = MAX(updated_at, ?) WHERE id = ?',
				params: [at, itemId]
			});
			this.tables.add('items');
		}
		this.touched.clear();
		await db.write(this.stmts, this.tables);
	}
}

function clean(row: Row, cols: string[]): Record<string, SqlValue> {
	const out: Record<string, SqlValue> = {};
	for (const c of cols) {
		const v = row[c] as SqlValue;
		if (!(v instanceof Uint8Array)) out[c] = v;
	}
	return out;
}
