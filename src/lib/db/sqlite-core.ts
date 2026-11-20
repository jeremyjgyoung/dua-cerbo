// Runs queries and batches on an open SQLite handle.
// Shared by the browser worker and the Node driver used in tests,
// so both go through exactly the same code.

import type { SqlValue, Stmt } from './driver';

/** The small part of the SQLite "oo1" database object that this app uses. */
export interface RawDb {
	exec(opts: {
		sql: string;
		bind?: SqlValue[];
		rowMode?: 'array';
		columnNames?: string[];
		returnValue?: 'resultRows';
	}): unknown;
	close(): void;
}

export interface RawResult {
	cols: string[];
	rows: SqlValue[][];
}

export function runQuery(db: RawDb, sql: string, params: SqlValue[] = []): RawResult {
	const cols: string[] = [];
	const rows = db.exec({
		sql,
		bind: params.length ? params : undefined,
		rowMode: 'array',
		columnNames: cols,
		returnValue: 'resultRows'
	}) as SqlValue[][];
	return { cols, rows };
}

export function runBatch(db: RawDb, stmts: Stmt[]): void {
	db.exec({ sql: 'BEGIN IMMEDIATE' });
	try {
		for (const s of stmts) {
			db.exec({ sql: s.sql, bind: s.params && s.params.length ? s.params : undefined });
		}
		db.exec({ sql: 'COMMIT' });
	} catch (err) {
		try {
			db.exec({ sql: 'ROLLBACK' });
		} catch {
			// The transaction is already gone; the first error is the one to report.
		}
		throw err;
	}
}

/** Rows travel as arrays plus column names. This turns them back into objects. */
export function toObjects<T>(res: RawResult): T[] {
	const { cols, rows } = res;
	const out = new Array<T>(rows.length);
	for (let i = 0; i < rows.length; i++) {
		const row = rows[i];
		const obj: Record<string, SqlValue> = {};
		for (let c = 0; c < cols.length; c++) obj[cols[c]] = row[c];
		out[i] = obj as T;
	}
	return out;
}
