import { describe, expect, it } from 'vitest';
import { openTestDb } from '#lib/db/test-db.js';
import { addItem } from './add';
import { BUYS_SQL, type BuyRow } from './buy';
import { GROCERY_SQL, type GroceryRow } from './grocery';
import { INBOX_SQL, sortCapture } from './inbox';

const DEVICE = 'test-device';
const TODAY = '2026-11-20';

describe('a capture in the inbox', () => {
	it('can go on the grocery list, where the amount is read out of it', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, { kind: 'capture', title: 'oat milk x2' });
		await sortCapture(db, DEVICE, id, 'grocery', TODAY);
		const list = await db.query<GroceryRow>(GROCERY_SQL);
		expect(list.map((g) => [g.title, g.amount, g.section])).toEqual([
			['Oat milk', 2, 'Dairy and eggs']
		]);
		expect(await db.query(INBOX_SQL)).toEqual([]);
	});

	it('stays in the inbox when it cannot be read as a thing to get', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, { kind: 'capture', title: '500 g' });
		await sortCapture(db, DEVICE, id, 'grocery', TODAY);
		expect(await db.query<GroceryRow>(GROCERY_SQL)).toEqual([]);
		expect(await db.query(INBOX_SQL)).toHaveLength(1);
	});

	it('can become a clip in To buy, and keeps its link', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, {
			kind: 'capture',
			title: 'Desk lamp https://www.lumen.example/lamp'
		});
		await sortCapture(db, DEVICE, id, 'buy', TODAY);
		const [clip] = await db.query<BuyRow>(BUYS_SQL);
		expect(clip).toMatchObject({
			id,
			title: 'Desk lamp',
			url: 'https://www.lumen.example/lamp',
			shop: 'lumen.example',
			state: 'thinking',
			due_day: null
		});
		expect(await db.query(INBOX_SQL)).toEqual([]);
	});
});
