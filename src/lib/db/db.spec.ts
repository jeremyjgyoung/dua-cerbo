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

	/** A database as the first version of the app left it, with a few rows that point at each other. */
	async function versionOne() {
		const driver = createNodeDriver();
		await driver.open();
		await migrate(driver, MIGRATIONS.slice(0, 1));
		await driver.batch([
			{
				sql: `INSERT INTO items (id, kind, title, body, created_at, updated_at) VALUES ('n1', 'note', 'Trip notes', 'pack the tent', 1, 1)`
			},
			{
				sql: `INSERT INTO items (id, kind, title, parent_id, created_at, updated_at) VALUES ('t1', 'todo', 'Book the train', 'n1', 2, 2)`
			},
			{ sql: `INSERT INTO todos (item_id, due_day) VALUES ('t1', '2026-11-20')` },
			{ sql: `INSERT INTO tags (id, name, created_at) VALUES ('g1', 'travel', 1)` },
			{ sql: `INSERT INTO item_tags (item_id, tag_id) VALUES ('t1', 'g1')` },
			{ sql: `INSERT INTO links (id, from_id, to_id, created_at) VALUES ('l1', 't1', 'n1', 3)` }
		]);
		return driver;
	}
	const ITEMS = 'SELECT n, id, kind, title, body, parent_id, created_at FROM items ORDER BY n';
	const FIND =
		'SELECT i.id FROM items_fts f JOIN items i ON i.n = f.rowid WHERE items_fts MATCH ? ORDER BY i.n';

	it('upgrade a version 1 database and keep its rows, its links and its search', async () => {
		const driver = await versionOne();
		const before = await driver.query(ITEMS);

		expect(await migrate(driver, MIGRATIONS)).toBe(MIGRATIONS.length - 1);

		expect(await driver.query(ITEMS)).toEqual(before);
		expect(await driver.query('SELECT due_day FROM todos')).toEqual([{ due_day: '2026-11-20' }]);
		expect(await driver.query(FIND, ['tent'])).toEqual([{ id: 'n1' }]);
		expect(await driver.query(FIND, ['train'])).toEqual([{ id: 't1' }]);
		// Foreign keys are on again, and nothing points at a row that is gone.
		expect(await driver.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
		expect(await driver.query('PRAGMA foreign_key_check')).toEqual([]);
		await expect(
			driver.batch([{ sql: `INSERT INTO todos (item_id) VALUES ('nobody')` }])
		).rejects.toThrow();

		// The search index follows a later edit, and a new kind of item is allowed.
		await driver.batch([
			{ sql: `UPDATE all_items SET title = 'Book the ferry' WHERE id = 't1'` },
			{
				sql: `INSERT INTO all_items (id, kind, title, created_at, updated_at, space_id)
					VALUES ('p1', 'project', 'Lisbon trip', 4, 4, (SELECT id FROM spaces))`
			}
		]);
		expect(await driver.query(FIND, ['train'])).toEqual([]);
		expect(await driver.query(FIND, ['ferry'])).toEqual([{ id: 't1' }]);
		expect(await driver.query(FIND, ['lisbon'])).toEqual([{ id: 'p1' }]);
	});

	it('roll back a rebuild that would leave a row pointing at nothing', async () => {
		const driver = await versionOne();
		const broken = {
			version: 2,
			foreignKeysOff: true,
			sql: `DELETE FROM items WHERE id = 'n1';
				CREATE TEMP TABLE fk_guard (broken INTEGER NOT NULL CHECK (broken = 0));
				INSERT INTO fk_guard SELECT COUNT(*) FROM pragma_foreign_key_check;
				DROP TABLE fk_guard;`
		};
		await expect(migrate(driver, [MIGRATIONS[0], broken])).rejects.toThrow();
		expect(await driver.query(`SELECT id FROM items WHERE id = 'n1'`)).toEqual([{ id: 'n1' }]);
		expect(await driver.query('PRAGMA user_version')).toEqual([{ user_version: 1 }]);
		expect(await driver.query('PRAGMA foreign_keys')).toEqual([{ foreign_keys: 1 }]);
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
