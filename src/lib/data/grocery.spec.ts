import { describe, expect, it } from 'vitest';
import type { Db } from '#lib/db/driver.js';
import { openTestDb } from '#lib/db/test-db.js';
import { amountText } from '#lib/grocery/ingredients.js';
import { addItem } from './add';
import {
	CURRENT_STORE_SQL,
	GROCERY_COUNT_SQL,
	GROCERY_SQL,
	LIST_RECIPES_SQL,
	OWN_STORES_SQL,
	RECIPES_SQL,
	STORE_ORDER_SQL,
	addGrocery,
	addRecipe,
	addStore,
	allStores,
	bySection,
	clearBasket,
	moveStoreSection,
	onListAlready,
	orderOf,
	removeGrocery,
	resetOrder,
	setGot,
	setSection,
	setStore,
	takeOffRecipe,
	type GroceryRow,
	type ListRecipe,
	type RecipeChoice
} from './grocery';
import { NAV_COUNTS_SQL, type NavCounts } from './overview';
import { SEARCH_SQL, ftsQuery, type Hit } from './search';
import { SOMEDAY_SQL, TODAY_SQL, todayParams } from './tasks';

const DEVICE = 'test-device';
const TODAY = '2026-11-20';

const list = (db: Db) => db.query<GroceryRow>(GROCERY_SQL);
const line = (r: GroceryRow) => `${r.title} ${amountText(r.amount, r.unit)}`.trim();
const savedOrder = (db: Db, store: string) =>
	db.query<{ section: string }>(STORE_ORDER_SQL, [store]);

describe('the grocery list', () => {
	it('takes things with an amount, guesses their section, and is no task of the day', async () => {
		const db = await openTestDb();
		await addGrocery(db, DEVICE, { name: 'oat milk', amount: 2 });
		await addGrocery(db, DEVICE, { name: 'Red lentils', amount: 500, unit: 'g' });
		await addGrocery(db, DEVICE, { name: 'dish soap' });

		const rows = await list(db);
		expect(rows.map((r) => [line(r), r.section])).toEqual([
			['Oat milk 2', 'Dairy and eggs'],
			['Red lentils 500 g', 'Pantry'],
			['Dish soap', 'Household']
		]);
		expect(await db.query(GROCERY_COUNT_SQL)).toEqual([{ n: 3 }]);
		// Groceries are not to-dos: not today, not someday, not in the sidebar count.
		expect(await db.query(TODAY_SQL, todayParams(TODAY))).toEqual([]);
		expect(await db.query(SOMEDAY_SQL)).toEqual([]);
		expect((await db.query<NavCounts>(NAV_COUNTS_SQL))[0].tasks).toBe(0);
		expect((await db.query<Hit>(SEARCH_SQL, [ftsQuery('lentils')!, 5])).map((h) => h.kind)).toEqual(
			['grocery']
		);
	});

	it('adds to a thing that is already on it, whatever the spelling', async () => {
		const db = await openTestDb();
		await addGrocery(db, DEVICE, { name: 'Lemons', amount: 3 });
		await addGrocery(db, DEVICE, { name: 'lemon', amount: 2 });
		await addGrocery(db, DEVICE, { name: 'Garlic' });
		await addGrocery(db, DEVICE, { name: 'garlic', amount: 1, unit: 'head' });
		expect((await list(db)).map(line)).toEqual(['Lemons 5', 'Garlic 1 head']);
	});

	it('goes by the sections of the store, in the order of that store', async () => {
		const db = await openTestDb();
		for (const name of ['Lemons', 'Dish soap', 'Red lentils', 'Sourdough loaf', 'Kombu flakes']) {
			await addGrocery(db, DEVICE, { name });
		}
		const rows = await list(db);
		const walk = (store: string, saved: { section: string }[] = []) =>
			bySection(rows, orderOf(store, saved)).map((g) => `${g.n} ${g.section}`);
		expect(walk('wholefoods')).toEqual([
			'1 Produce',
			'2 Bakery',
			'6 Pantry',
			'8 Household',
			'9 Other'
		]);
		expect(walk('costco')).toEqual(['1 Household', '2 Pantry', '6 Produce', '8 Bakery', '9 Other']);

		// A thing in the wrong section is moved, and the list follows.
		const kombu = rows.find((r) => r.title === 'Kombu flakes')!;
		await setSection(db, DEVICE, kombu.id, 'Pantry');
		expect(bySection(await list(db), orderOf('wholefoods', [])).map((g) => g.items.length)).toEqual(
			[1, 1, 2, 1]
		);
	});

	it('lets the order of a store be changed, put back, and kept for a new store', async () => {
		const db = await openTestDb();
		const usual = orderOf('wholefoods', []);
		await moveStoreSection(db, 'wholefoods', usual, 'Bakery', -1);
		let order = orderOf('wholefoods', await savedOrder(db, 'wholefoods'));
		expect(order.slice(0, 3)).toEqual(['Bakery', 'Produce', 'Meat and fish']);
		// The first cannot go earlier, and the other store is as it was.
		await moveStoreSection(db, 'wholefoods', order, 'Bakery', -1);
		expect(await savedOrder(db, 'costco')).toEqual([]);

		const corner = (await addStore(db, DEVICE, 'Corner shop', order))!;
		expect((await db.query<{ value: string }>(CURRENT_STORE_SQL))[0].value).toBe(corner);
		expect(orderOf(corner, await savedOrder(db, corner))[0]).toBe('Bakery');
		const stores = allStores(await db.query<{ id: string; name: string }>(OWN_STORES_SQL));
		expect(stores.map((s) => s.name)).toEqual([
			'Whole Foods',
			'Costco',
			'My own order',
			'Corner shop'
		]);

		await resetOrder(db, 'wholefoods');
		order = orderOf('wholefoods', await savedOrder(db, 'wholefoods'));
		expect(order).toEqual(usual);
		await setStore(db, 'costco');
		expect((await db.query<{ value: string }>(CURRENT_STORE_SQL))[0].value).toBe('costco');
	});

	it('has a basket that can be cleared, and remembers a thing for the next trip', async () => {
		const db = await openTestDb();
		const eggs = (await addGrocery(db, DEVICE, { name: 'Eggs', amount: 12 }))!;
		const milk = (await addGrocery(db, DEVICE, { name: 'Oat milk', amount: 2 }))!;
		await setSection(db, DEVICE, eggs, 'Bakery');
		await setGot(db, DEVICE, eggs, true);
		expect(await db.query(GROCERY_COUNT_SQL)).toEqual([{ n: 1 }]);
		expect(await clearBasket(db, DEVICE)).toBe(1);
		expect((await list(db)).map((r) => r.title)).toEqual(['Oat milk']);
		// What is cleared is not found by search any more.
		expect(await db.query(SEARCH_SQL, [ftsQuery('eggs')!, 5])).toEqual([]);

		// The same thing again is the same row: its section is remembered, its old amount is not.
		expect(await addGrocery(db, DEVICE, { name: 'eggs', amount: 6 })).toBe(eggs);
		const back = (await list(db)).find((r) => r.id === eggs)!;
		expect([line(back), back.section, back.got_at]).toEqual(['Eggs 6', 'Bakery', null]);

		await removeGrocery(db, DEVICE, milk);
		expect((await list(db)).map((r) => r.title)).toEqual(['Eggs']);
	});
});

describe('recipes on the grocery list', () => {
	const soup = {
		title: 'Red lentil soup',
		serves: 6,
		things: [
			{ name: 'red lentils', amount: 500, unit: 'g' },
			{ name: 'carrots', amount: 4, unit: '' },
			{ name: 'garlic', amount: 1, unit: 'head' }
		]
	};
	const chicken = {
		title: 'Lemon chicken traybake',
		serves: 4,
		things: [
			{ name: 'chicken thighs', amount: 8, unit: '' },
			{ name: 'garlic', amount: 1, unit: 'head' }
		]
	};

	it('put their things on the list once, and say which recipe each is for', async () => {
		const db = await openTestDb();
		await addGrocery(db, DEVICE, { name: 'Carrots', amount: 2 });
		expect(await addRecipe(db, DEVICE, soup)).toBe(3);
		await addRecipe(db, DEVICE, chicken);

		const rows = await list(db);
		const byName = [...rows].sort((a, b) => a.title.localeCompare(b.title));
		expect(byName.map((r) => [line(r), r.recipes?.split('\n') ?? []])).toEqual([
			['Carrots 6', ['Red lentil soup']],
			['Chicken thighs 8', ['Lemon chicken traybake']],
			['Garlic 2 head', ['Lemon chicken traybake', 'Red lentil soup']],
			['Red lentils 500 g', ['Red lentil soup']]
		]);
		const recipes = await db.query<ListRecipe>(LIST_RECIPES_SQL);
		expect(recipes.map((r) => [r.title, r.things, r.serves])).toEqual([
			['Red lentil soup', 3, 6],
			['Lemon chicken traybake', 2, 4]
		]);
		expect(onListAlready('Garlic', rows)?.title).toBe('Garlic');
		expect(onListAlready('Parmesan', rows)).toBeNull();

		// The same recipe again, for more people, changes its amounts and adds nothing twice.
		await addRecipe(db, DEVICE, {
			...soup,
			serves: 12,
			things: [{ name: 'red lentils', amount: 1000, unit: 'g' }]
		});
		expect((await list(db)).map(line)).toContain('Red lentils 1000 g');
		expect(await list(db)).toHaveLength(4);
	});

	it('can be taken off: what only they needed goes, what others need stays', async () => {
		const db = await openTestDb();
		await addGrocery(db, DEVICE, { name: 'Carrots', amount: 2 });
		await addRecipe(db, DEVICE, soup);
		await addRecipe(db, DEVICE, chicken);
		await takeOffRecipe(db, DEVICE, 'Red lentil soup');
		expect((await list(db)).map(line).sort()).toEqual([
			'Carrots 2',
			'Chicken thighs 8',
			'Garlic 1 head'
		]);
		expect((await db.query<ListRecipe>(LIST_RECIPES_SQL)).map((r) => r.title)).toEqual([
			'Lemon chicken traybake'
		]);
	});

	it('are found among the notes and saved items with the tag "recipe"', async () => {
		const db = await openTestDb();
		await addItem(db, DEVICE, {
			kind: 'note',
			title: 'Granola',
			tags: ['recipe'],
			body: '- 300 g oats'
		});
		await addItem(db, DEVICE, { kind: 'saved', title: 'Dal', tags: ['recipe', 'dinner'] });
		await addItem(db, DEVICE, { kind: 'note', title: 'Not a recipe', tags: ['food'] });
		const found = await db.query<RecipeChoice>(RECIPES_SQL);
		expect(found.map((r) => r.title).sort()).toEqual(['Dal', 'Granola']);
	});
});
