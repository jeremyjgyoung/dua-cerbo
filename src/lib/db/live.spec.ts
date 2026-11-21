import { describe, expect, it, vi } from 'vitest';
import type { Db } from './driver';
import { queryFor, settled } from './live.svelte';
import { openTestDb } from './test-db';

interface Row {
	id: number;
	v: string;
}
const SQL = 'SELECT id, v FROM t ORDER BY id';

/** A database with one small table, and a count of the questions asked of it. */
async function open(): Promise<{ db: Db; asked: () => number }> {
	const real = await openTestDb();
	await real.write(
		[
			{ sql: 'CREATE TABLE t (id INTEGER PRIMARY KEY, v TEXT)' },
			{ sql: "INSERT INTO t (id, v) VALUES (1, 'a'), (2, 'b')" }
		],
		['t']
	);
	let n = 0;
	const db: Db = {
		...real,
		query: (sql, params) => {
			n++;
			return real.query(sql, params);
		}
	};
	return { db, asked: () => n };
}

const set = (db: Db, id: number, v: string) =>
	db.write([{ sql: 'UPDATE t SET v = ? WHERE id = ?', params: [v, id] }], ['t']);

describe('kept answers', () => {
	it('ask the database once when the same question is asked twice', async () => {
		const { db, asked } = await open();
		const a = queryFor<Row>(db, SQL, [], ['t']);
		const b = queryFor<Row>(db, SQL, [], ['t']);
		expect(b).toBe(a);

		a.retain();
		b.retain();
		expect(a.ready).toBe(false);
		await settled();
		expect(a.ready).toBe(true);
		expect(a.rows.map((r) => r.v)).toEqual(['a', 'b']);
		expect(asked()).toBe(1);

		// A different value is a different question.
		expect(queryFor<Row>(db, 'SELECT id, v FROM t WHERE id = ?', [1], ['t'])).not.toBe(a);
	});

	it('are there at once for the next screen, with no new question', async () => {
		const { db, asked } = await open();
		const first = queryFor<Row>(db, SQL, [], ['t']);
		first.retain();
		await settled();
		first.release();

		const again = queryFor<Row>(db, SQL, [], ['t']);
		expect(again.ready).toBe(true);
		expect(again.rows).toHaveLength(2);
		again.retain();
		await settled();
		expect(asked()).toBe(1);
	});

	it('follow a write while in use', async () => {
		const { db } = await open();
		const q = queryFor<Row>(db, SQL, [], ['t']);
		q.retain();
		await settled();

		await set(db, 2, 'changed');
		await vi.waitFor(() => expect(q.rows[1].v).toBe('changed'));
	});

	it('wait until they are used again after a write nobody was watching', async () => {
		const { db, asked } = await open();
		const q = queryFor<Row>(db, SQL, [], ['t']);
		q.retain();
		await settled();
		q.release();

		await set(db, 2, 'changed');
		await set(db, 1, 'also changed');
		expect(asked()).toBe(1);
		// The old rows are still there for the first draw, then the new ones replace them.
		expect(q.rows[1].v).toBe('b');
		q.retain();
		await vi.waitFor(() => expect(q.rows[1].v).toBe('changed'));
		expect(asked()).toBe(2);
	});

	it('keep the rows that did not change, so only the changed ones are drawn again', async () => {
		const { db, asked } = await open();
		const q = queryFor<Row>(db, SQL, [], ['t']);
		q.retain();
		await settled();
		const before = q.rows;

		// A write that changes nothing this query reads leaves the rows as they are.
		await set(db, 2, 'b');
		await vi.waitFor(() => expect(asked()).toBe(2));
		await settled();
		expect(q.rows).toBe(before);

		await set(db, 2, 'changed');
		await vi.waitFor(() => expect(q.rows).not.toBe(before));
		expect(q.rows[0]).toBe(before[0]);
		expect(q.rows[1]).not.toBe(before[1]);
	});

	it('start again with a newly opened database', async () => {
		const one = await open();
		const a = queryFor<Row>(one.db, SQL, [], ['t']);
		a.retain();
		await settled();

		const two = await open();
		const b = queryFor<Row>(two.db, SQL, [], ['t']);
		expect(b).not.toBe(a);
		expect(b.ready).toBe(false);
	});
});
