// The driver used by tests in Node: the same SQLite build, held in memory.

import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type { Driver, OpenInfo, SqlValue, Stmt } from './driver';
import { runBatch, runQuery, toObjects, type RawDb } from './sqlite-core';

/** Runs a function and gives its result, or its error, as a promise. */
const later = <T>(fn: () => T) => new Promise<T>((resolve) => resolve(fn()));

export function createNodeDriver(): Driver {
	let db: RawDb | null = null;
	let exportDb: (() => Uint8Array) | null = null;

	const need = () => {
		if (!db) throw new Error('The database is not open.');
		return db;
	};

	return {
		async open(): Promise<OpenInfo> {
			const sqlite3 = await sqlite3InitModule();
			const handle = new sqlite3.oo1.DB(':memory:', 'c');
			db = handle as unknown as RawDb;
			exportDb = () => sqlite3.capi.sqlite3_js_db_export(handle);
			db.exec({ sql: 'PRAGMA foreign_keys = ON' });
			return { persistent: false, sqliteVersion: sqlite3.version.libVersion };
		},
		query<T>(sql: string, params: SqlValue[] = []): Promise<T[]> {
			return later(() => toObjects<T>(runQuery(need(), sql, params)));
		},
		batch(stmts: Stmt[]): Promise<void> {
			return later(() => runBatch(need(), stmts));
		},
		exportFile(): Promise<Uint8Array> {
			return later(() => {
				need();
				return exportDb!();
			});
		},
		close(): Promise<void> {
			return later(() => {
				if (db) db.close();
				db = null;
			});
		}
	};
}
