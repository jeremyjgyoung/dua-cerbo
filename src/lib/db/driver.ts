// The one interface between the app and SQLite.
// The app uses `Db`. Only the `Driver` behind it changes between platforms:
// WebAssembly SQLite in a worker now, native SQLite in a desktop shell later.

export type SqlValue = string | number | null | Uint8Array;

export interface Stmt {
	sql: string;
	params?: SqlValue[];
}

export interface OpenInfo {
	/** False when the browser gave no file storage and the data lives in memory only. */
	persistent: boolean;
	sqliteVersion: string;
}

export interface Driver {
	open(): Promise<OpenInfo>;
	query<T = Record<string, SqlValue>>(sql: string, params?: SqlValue[]): Promise<T[]>;
	/** Runs all statements in one transaction. Rolls everything back if one fails. */
	batch(stmts: Stmt[]): Promise<void>;
	exportFile(): Promise<Uint8Array>;
	close(): Promise<void>;
}

export interface Db {
	info: OpenInfo;
	query: Driver['query'];
	/**
	 * Runs the batch, then tells every query that reads one of `tables` to run again.
	 * The table '*' stands for all of them: another space was opened, so every answer is old.
	 */
	write(stmts: Stmt[], tables: Iterable<string>): Promise<void>;
	subscribe(tables: readonly string[], fn: () => void): () => void;
	exportFile(): Promise<Uint8Array>;
	close(): Promise<void>;
}

/** Wraps a driver with change notification. */
export function createDb(driver: Driver, info: OpenInfo): Db {
	const subs = new Set<{ tables: readonly string[]; fn: () => void }>();
	let pending: Set<string> | null = null;

	const flush = () => {
		const touched = pending;
		pending = null;
		if (!touched) return;
		for (const s of [...subs]) {
			if (touched.has('*') || s.tables.some((t) => touched.has(t))) s.fn();
		}
	};

	return {
		info,
		query: (sql, params) => driver.query(sql, params),
		async write(stmts, tables) {
			if (stmts.length === 0) return;
			await driver.batch(stmts);
			// Several writes in one tick cause one round of re-queries.
			if (!pending) {
				pending = new Set();
				queueMicrotask(flush);
			}
			for (const t of tables) pending.add(t);
		},
		subscribe(tables, fn) {
			const entry = { tables, fn };
			subs.add(entry);
			return () => subs.delete(entry);
		},
		exportFile: () => driver.exportFile(),
		close: () => driver.close()
	};
}
