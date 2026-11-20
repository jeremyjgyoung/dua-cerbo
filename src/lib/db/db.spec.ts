import { describe, expect, it } from 'vitest';
import { createDb } from './driver';
import { migrate } from './migrate';
import { createNodeDriver } from './node-driver';
import { MIGRATIONS } from './schema';
import { openTestDb } from './test-db';
import { Tx } from './tx';
import { newId } from '#lib/utils/ids.js';

describe('driver', () => {
	it('reports the SQLite version and has full-text search', async () => {
		const driver = createNodeDriver();
		const info = await driver.open();
		expect(info.sqliteVersion).toMatch(/^3\./);
		const opts = await driver.query<{ compile_options: string }>('PRAGMA compile_options');
		expect(opts.map((o) => o.compile_options)).toContain('ENABLE_FTS5');
	});

	it('rolls a whole batch back when one statement fails', async () => {
		const driver = createNodeDriver();
		await driver.open();
		await driver.batch([{ sql: 'CREATE TABLE t (a INTEGER PRIMARY KEY)' }]);
		await expect(
			driver.batch([
				{ sql: 'INSERT INTO t (a) VALUES (?)', params: [1] },
				{ sql: 'INSERT INTO t (a) VALUES (?)', params: [1] }
			])
		).rejects.toThrow();
		expect(await driver.query('SELECT a FROM t')).toEqual([]);
	});
});

describe('migrations', () => {
	it('run once, and running them again changes nothing', async () => {
		const driver = createNodeDriver();
		await driver.open();
		expect(await migrate(driver, MIGRATIONS)).toBe(MIGRATIONS.length);
		expect(await migrate(driver, MIGRATIONS)).toBe(0);
		const v = await driver.query<{ user_version: number }>('PRAGMA user_version');
		expect(v[0].user_version).toBe(MIGRATIONS[MIGRATIONS.length - 1].version);
	});
});

describe('writes', () => {
	it('log one row for an insert and one for each changed field', async () => {
		const db = await openTestDb();
		const id = newId();
		const tx = new Tx('device-a', 1000);
		tx.insert(
			'items',
			{ id, kind: 'todo', title: 'Buy milk', created_at: 1000, updated_at: 1000 },
			id
		);
		tx.insert('todos', { item_id: id, due_day: '2026-11-20' }, id);
		await tx.commit(db);

		const tx2 = new Tx('device-a', 2000);
		tx2.update('todos', { item_id: id }, { due_day: '2026-11-21', due_time: '10:00' }, id);
		await tx2.commit(db);

		const log = await db.query<{ tbl: string; op: string; col: string | null; value: string }>(
			'SELECT tbl, op, col, value FROM change_log WHERE item_id = ? ORDER BY seq',
			[id]
		);
		expect(log.map((l) => `${l.tbl}:${l.op}:${l.col}`)).toEqual([
			'items:insert:null',
			'todos:insert:null',
			'todos:update:due_day',
			'todos:update:due_time'
		]);
		expect(JSON.parse(log[2].value)).toBe('2026-11-21');

		// A change to the to-do also moves the item's "updated" time.
		const item = await db.query<{ updated_at: number }>(
			'SELECT updated_at FROM items WHERE id = ?',
			[id]
		);
		expect(item[0].updated_at).toBe(2000);
	});

	it('tell only the queries that read a touched table', async () => {
		const db = await openTestDb();
		let items = 0;
		let tags = 0;
		db.subscribe(['items'], () => items++);
		db.subscribe(['tags'], () => tags++);
		const id = newId();
		const tx = new Tx('device-a');
		tx.insert('items', { id, kind: 'note', title: 'A', created_at: 1, updated_at: 1 }, id);
		await tx.commit(db);
		await Promise.resolve();
		expect(items).toBe(1);
		expect(tags).toBe(0);
	});
});

describe('search', () => {
	it('finds a new item by a word and by the start of a word, and follows edits', async () => {
		const db = await openTestDb();
		const id = newId();
		const tx = new Tx('device-a');
		tx.insert(
			'items',
			{ id, kind: 'note', title: 'Local-first sync options', created_at: 1, updated_at: 1 },
			id
		);
		await tx.commit(db);

		const find = (q: string) =>
			db.query<{ id: string }>(
				'SELECT i.id FROM items_fts f JOIN items i ON i.n = f.rowid WHERE items_fts MATCH ?',
				[q]
			);
		expect(await find('sync')).toEqual([{ id }]);
		expect(await find('opt*')).toEqual([{ id }]);

		const tx2 = new Tx('device-a');
		tx2.update('items', { id }, { title: 'Editor choices' }, id);
		await tx2.commit(db);
		expect(await find('sync')).toEqual([]);
		expect(await find('editor')).toEqual([{ id }]);
	});
});

describe('createDb', () => {
	it('keeps the database usable after a failed write', async () => {
		const driver = createNodeDriver();
		const info = await driver.open();
		await migrate(driver, MIGRATIONS);
		const db = createDb(driver, info);
		await expect(db.write([{ sql: 'INSERT INTO nope VALUES (1)' }], ['nope'])).rejects.toThrow();
		expect(await db.query('SELECT COUNT(*) AS c FROM items')).toEqual([{ c: 0 }]);
	});
});
