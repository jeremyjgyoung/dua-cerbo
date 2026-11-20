/// <reference lib="webworker" />
// The database worker. SQLite runs here so that queries never block typing.
// Storage: the "opfs-sahpool" option, which keeps the file in the browser's
// private file system and needs no special server headers.

import sqlite3InitModule from '@sqlite.org/sqlite-wasm';
import type { OpenInfo, SqlValue, Stmt } from './driver';
import { runBatch, runQuery, type RawDb } from './sqlite-core';

export type Req = { id: number } & (
	| { op: 'open' }
	| { op: 'query'; sql: string; params: SqlValue[] }
	| { op: 'batch'; stmts: Stmt[] }
	| { op: 'export' }
	| { op: 'close' }
);

export type Res =
	| {
			id: number;
			ok: true;
			cols?: string[];
			rows?: SqlValue[][];
			info?: OpenInfo;
			file?: Uint8Array;
	  }
	| { id: number; ok: false; error: string };

const FILE = '/dua-cerbo.sqlite3';

let db: RawDb | null = null;
let info: OpenInfo | null = null;
let exportDb: (() => Uint8Array) | null = null;
let release: (() => void) | null = null;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function open(): Promise<OpenInfo> {
	if (info) return info;
	const sqlite3 = await sqlite3InitModule();
	const version = sqlite3.version.libVersion;

	// Another tab may still be letting go of the file, so try a few times.
	let pool: Awaited<ReturnType<typeof sqlite3.installOpfsSAHPoolVfs>> | null = null;
	for (let attempt = 0; attempt < 5 && !pool; attempt++) {
		try {
			pool = await sqlite3.installOpfsSAHPoolVfs({
				name: 'dua-cerbo',
				// Never wipe stored data because start-up failed.
				preserveOnInitFailure: true
			});
		} catch {
			await sleep(150 * (attempt + 1));
		}
	}

	if (pool) {
		const handle = new pool.OpfsSAHPoolDb(FILE);
		db = handle as unknown as RawDb;
		exportDb = () => pool.exportFile(FILE);
		release = () => {
			pool.pauseVfs();
		};
		info = { persistent: true, sqliteVersion: version };
	} else {
		// No file storage (for example a private window). Keep working in memory.
		const handle = new sqlite3.oo1.DB(':memory:', 'c');
		db = handle as unknown as RawDb;
		exportDb = () => sqlite3.capi.sqlite3_js_db_export(handle);
		info = { persistent: false, sqliteVersion: version };
	}

	db.exec({ sql: 'PRAGMA foreign_keys = ON' });
	return info;
}

function need(): RawDb {
	if (!db) throw new Error('The database is not open.');
	return db;
}

self.onmessage = async (ev: MessageEvent<Req>) => {
	const req = ev.data;
	let res: Res;
	const transfer: Transferable[] = [];
	try {
		switch (req.op) {
			case 'open':
				res = { id: req.id, ok: true, info: await open() };
				break;
			case 'query': {
				const r = runQuery(need(), req.sql, req.params);
				res = { id: req.id, ok: true, cols: r.cols, rows: r.rows };
				break;
			}
			case 'batch':
				runBatch(need(), req.stmts);
				res = { id: req.id, ok: true };
				break;
			case 'export': {
				need();
				const file = exportDb!();
				transfer.push(file.buffer);
				res = { id: req.id, ok: true, file };
				break;
			}
			case 'close':
				if (db) db.close();
				db = null;
				info = null;
				if (release) release();
				release = null;
				res = { id: req.id, ok: true };
				break;
		}
	} catch (err) {
		res = { id: req.id, ok: false, error: err instanceof Error ? err.message : String(err) };
	}
	(self as unknown as DedicatedWorkerGlobalScope).postMessage(res, transfer);
};
