// The grocery list: things to get, in the order of the sections of the store you are in.
// A thing is an item of kind 'grocery'. Why it is on the list is kept in `grocery_sources`:
// one row when it was added by hand, and one row for each recipe that needs it.

import type { Db, SqlValue } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import { amountText, amountsText, nameKey, type Ingredient } from '#lib/grocery/ingredients.js';
import {
	BUILT_IN_STORES,
	SECTIONS,
	fullOrder,
	sectionFor,
	type Section
} from '#lib/grocery/sections.js';
import { newId } from '#lib/utils/ids.js';
import { movedBy } from '#lib/utils/order.js';
import { TAGS_COL, tagItem } from './refs';

export interface GroceryRow {
	id: string;
	title: string;
	amount: number | null;
	unit: string;
	section: string;
	/** Not null when it is in the basket. */
	got_at: number | null;
	/** The names of the recipes that need it, one on each line. Null when it was added by hand only. */
	recipes: string | null;
	/** The amounts it is on the list for, as JSON: one for what was typed, one for each recipe. */
	parts: string | null;
	/** Its tags, with a space between them. */
	tags: string | null;
}

/**
 * The amount to show for a thing. When everything it is for is in one unit, that is the amount
 * on the list. When the units differ ("1 head" for one recipe, "3 cloves" for another), they
 * cannot be added up, so each is shown: "1 head + 3 clove".
 */
export function shownAmount(r: Pick<GroceryRow, 'amount' | 'unit' | 'parts'>): string {
	const parts = readParts(r.parts);
	const units = new Set(parts.filter((p) => p.amount !== null).map((p) => p.unit));
	return units.size > 1 ? amountsText(parts) : amountText(r.amount, r.unit);
}

function readParts(json: string | null): { amount: number | null; unit: string }[] {
	if (!json) return [];
	try {
		return JSON.parse(json) as { amount: number | null; unit: string }[];
	} catch {
		return [];
	}
}

/** Everything on the list and in the basket. Things that were cleared away are not in it. */
export const GROCERY_SQL = `
SELECT i.id, i.title, g.amount, g.unit, g.section, g.got_at, ${TAGS_COL} AS tags,
	(SELECT group_concat(s.recipe_title, char(10) ORDER BY s.recipe_title) FROM grocery_sources s
		WHERE s.item_id = i.id AND s.deleted_at IS NULL AND s.recipe_title <> '') AS recipes,
	(SELECT json_group_array(json_object('amount', s.amount, 'unit', s.unit) ORDER BY s.created_at, s.id)
		FROM grocery_sources s
		WHERE s.item_id = i.id AND s.deleted_at IS NULL) AS parts
FROM items i JOIN grocery_items g ON g.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'grocery' AND g.cleared_at IS NULL
ORDER BY i.created_at, i.n`;

export const GROCERY_TABLES = [
	'items',
	'grocery_items',
	'grocery_sources',
	'stores',
	'store_sections',
	'item_tags',
	'tags',
	'meta'
] as const;

export const GROCERY_COUNT_SQL = `
SELECT COUNT(*) AS n FROM items i JOIN grocery_items g ON g.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'grocery' AND g.cleared_at IS NULL AND g.got_at IS NULL`;

export interface ListRecipe {
	title: string;
	/** The note or saved item the recipe is in, when it is in one. */
	item_id: string | null;
	kind: string | null;
	serves: number | null;
	things: number;
}

/** The recipes that put things on the list, in the order they were added. */
export const LIST_RECIPES_SQL = `
SELECT x.title, x.item_id, (SELECT r.kind FROM items r WHERE r.id = x.item_id) AS kind, x.serves, x.things
FROM (
	SELECT s.recipe_title AS title, MAX(s.recipe_item_id) AS item_id, MAX(s.serves) AS serves,
		COUNT(*) AS things, MIN(s.created_at) AS first
	FROM grocery_sources s
	JOIN items i ON i.id = s.item_id
	JOIN grocery_items g ON g.item_id = s.item_id
	WHERE s.deleted_at IS NULL AND s.recipe_title <> '' AND i.deleted_at IS NULL AND g.cleared_at IS NULL
	GROUP BY s.recipe_title
) x
ORDER BY x.first, x.title`;

export interface RecipeChoice {
	id: string;
	kind: 'note' | 'saved';
	title: string;
	body: string;
}

/** Notes and saved items with the tag "recipe": the recipes a list can be made from. */
export const RECIPES_SQL = `
SELECT i.id, i.kind, i.title, i.body
FROM items i
JOIN item_tags it ON it.item_id = i.id AND it.deleted_at IS NULL
JOIN tags t ON t.id = it.tag_id AND t.name = 'recipe'
WHERE i.deleted_at IS NULL AND i.kind IN ('note', 'saved')
ORDER BY i.updated_at DESC`;
export const RECIPE_TABLES = ['items', 'item_tags', 'tags'] as const;

// ---- stores and their order ----

export interface Store {
	id: string;
	name: string;
	/** True for a store the person added. */
	own: boolean;
	line: string;
}

export const OWN_STORES_SQL = `SELECT id, name FROM stores WHERE deleted_at IS NULL ORDER BY position, id`;

/** Gives a store you added another name. */
export async function renameStore(
	db: Db,
	deviceId: string,
	storeId: string,
	name: string
): Promise<void> {
	const n = name.trim();
	if (!n) return;
	const tx = new Tx(deviceId);
	tx.update('stores', { id: storeId }, { name: n }, null);
	await tx.commit(db);
}

/**
 * Takes away a store you added. If it is the store you are in, the list goes back to the
 * first of the stores that are always there.
 */
export async function removeStore(db: Db, deviceId: string, storeId: string): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('stores', { id: storeId }, { deleted_at: tx.at }, null);
	tx.raw(
		"UPDATE meta SET value = ? WHERE key = 'grocery_store' AND value = ?",
		[BUILT_IN_STORES[0].id, storeId],
		['meta']
	);
	await tx.commit(db);
}
export const STORE_ORDER_SQL = `SELECT section FROM store_sections WHERE store_id = ? ORDER BY position`;
export const CURRENT_STORE_SQL = `SELECT value FROM meta WHERE key = 'grocery_store'`;

/** The stores to choose from: the built-in ones, then the ones the person added. */
export function allStores(own: readonly { id: string; name: string }[]): Store[] {
	return [
		...BUILT_IN_STORES.map((s) => ({ id: s.id, name: s.name, own: false, line: s.line })),
		...own.map((s) => ({
			id: s.id,
			name: s.name,
			own: true,
			line: `The order you gave for ${s.name}.`
		}))
	];
}

/** The order of the sections in a store: what the person set, or else the usual order. */
export function orderOf(storeId: string, saved: readonly { section: string }[]): Section[] {
	if (saved.length) return fullOrder(saved.map((r) => r.section));
	return fullOrder(BUILT_IN_STORES.find((s) => s.id === storeId)?.order ?? SECTIONS);
}

export interface SectionGroup {
	section: Section;
	/** Its place in the walk through the store, from 1. */
	n: number;
	items: GroceryRow[];
}

/** The things still to get, under their sections, in the order of the store. Empty sections are left out. */
export function bySection(items: readonly GroceryRow[], order: readonly Section[]): SectionGroup[] {
	const open = items.filter((i) => i.got_at === null);
	return order
		.map((section, i) => ({
			section,
			n: i + 1,
			items: open.filter(
				(it) => (order.includes(it.section as Section) ? it.section : 'Other') === section
			)
		}))
		.filter((g) => g.items.length > 0);
}

export async function setStore(db: Db, storeId: string): Promise<void> {
	await db.write(
		[
			{
				sql: "INSERT INTO meta (key, value) VALUES ('grocery_store', ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
				params: [storeId]
			}
		],
		['meta']
	);
}

async function saveOrder(db: Db, storeId: string, order: readonly string[]): Promise<void> {
	await db.write(
		[
			{ sql: 'DELETE FROM store_sections WHERE store_id = ?', params: [storeId] },
			...order.map((section, i) => ({
				sql: 'INSERT INTO store_sections (store_id, section, position) VALUES (?, ?, ?)',
				params: [storeId, section, i + 1] as SqlValue[]
			}))
		],
		['store_sections']
	);
}

/** Moves a section one place earlier (-1) or later (1) in the walk through a store. */
export async function moveStoreSection(
	db: Db,
	storeId: string,
	order: readonly Section[],
	section: Section,
	by: -1 | 1
): Promise<void> {
	const next = movedBy(order, order.indexOf(section), by);
	if (next) await saveOrder(db, storeId, next);
}

/** Puts a built-in store back to its usual order. */
export async function resetOrder(db: Db, storeId: string): Promise<void> {
	await db.write(
		[{ sql: 'DELETE FROM store_sections WHERE store_id = ?', params: [storeId] }],
		['store_sections']
	);
}

/** Adds a store. It starts with the order that is given, and becomes the store you are in. */
export async function addStore(
	db: Db,
	deviceId: string,
	name: string,
	order: readonly Section[]
): Promise<string | null> {
	const n = name.trim();
	if (!n) return null;
	const tx = new Tx(deviceId);
	const id = newId(tx.at);
	const rows = await db.query<{ p: number | null }>('SELECT MAX(position) AS p FROM stores');
	tx.insert('stores', { id, name: n, position: (rows[0]?.p ?? 0) + 1 }, null);
	await tx.commit(db);
	await saveOrder(db, id, order);
	await setStore(db, id);
	return id;
}

// ---- the things ----

export interface NewGrocery {
	name: string;
	amount?: number | null;
	unit?: string;
	/** Where it is in the store. Without one it is guessed from the name, or remembered from last time. */
	section?: string;
	/** The recipe that needs it. Without one it was added by hand. */
	recipe?: { itemId?: string | null; title: string; serves?: number | null };
	/** Tags for the thing. One that is on the list already keeps the tags it has, and gets these too. */
	tags?: string[];
	at?: number;
}

interface Found {
	id: string;
	title: string;
	deleted_at: number | null;
	got_at: number | null;
	cleared_at: number | null;
	unit: string;
}

interface SourceRow {
	id: string;
	recipe_title: string;
	amount: number | null;
	unit: string;
}

const LIVE_SOURCES_SQL = `
SELECT id, recipe_title, amount, unit FROM grocery_sources
WHERE item_id = ? AND deleted_at IS NULL ORDER BY created_at, id`;

/** The amount on the list: the amounts of its sources that are in the same unit, added up. */
function total(sources: readonly { amount: number | null; unit: string }[]): {
	amount: number | null;
	unit: string;
} {
	const first = sources.find((s) => s.amount !== null);
	if (!first) return { amount: null, unit: '' };
	const amount = sources
		.filter((s) => s.amount !== null && s.unit === first.unit)
		.reduce((sum, s) => sum + s.amount!, 0);
	return { amount, unit: first.unit };
}

/**
 * Puts a thing on the list. A thing with the same name that is already on it gets the amount added.
 * That goes for one in the basket too: it comes back out, and keeps the recipes it is for.
 * One that was cleared away before comes back, in the section it had then.
 */
export async function addGrocery(db: Db, deviceId: string, g: NewGrocery): Promise<string | null> {
	const name = g.name.replace(/\s+/g, ' ').trim();
	if (!name) return null;
	const at = g.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const key = nameKey(name);
	const source = {
		recipe_item_id: g.recipe?.itemId ?? null,
		recipe_title: g.recipe?.title ?? '',
		serves: g.recipe?.serves ?? null,
		amount: g.amount ?? null,
		unit: g.unit ?? ''
	};
	// The names are compared here, not in SQL by the stored key: the rule for "one and many"
	// has changed before ("apples" did not find "apple"), and stored keys keep the old rule.
	const found = (
		await db.query<Found>(
			`SELECT i.id, i.title, i.deleted_at, g.got_at, g.cleared_at, g.unit
			FROM grocery_items g JOIN items i ON i.id = g.item_id
			ORDER BY (i.deleted_at IS NULL) DESC, i.created_at DESC`
		)
	).find((r) => nameKey(r.title) === key);

	if (!found) {
		const id = newId(at);
		tx.insert(
			'items',
			{
				id,
				kind: 'grocery',
				title: name.charAt(0).toUpperCase() + name.slice(1),
				created_at: at,
				updated_at: at
			},
			id
		);
		tx.insert(
			'grocery_items',
			{
				item_id: id,
				name_key: key,
				amount: source.amount,
				unit: source.unit,
				section: g.section ?? sectionFor(name)
			},
			null,
			id
		);
		tx.insert(
			'grocery_sources',
			{ id: newId(at + 1), item_id: id, ...source, created_at: at },
			null
		);
		await tagItem(db, tx, id, g.tags ?? []);
		await tx.commit(db);
		return id;
	}

	const id = found.id;
	const onList = found.deleted_at === null && found.cleared_at === null;
	let sources: SourceRow[] = [];
	if (onList) {
		sources = await db.query<SourceRow>(LIVE_SOURCES_SQL, [id]);
	} else {
		// It was cleared away: this is a new trip, so what it was for then is over.
		tx.raw(
			'UPDATE grocery_sources SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
			[at, id],
			['grocery_sources']
		);
		if (found.deleted_at !== null) tx.update('items', { id }, { deleted_at: null }, id);
	}
	const same = sources.find((s) => s.recipe_title === source.recipe_title);
	if (same && source.recipe_title !== '') {
		// The same recipe again: its amount is replaced, not added twice.
		tx.update(
			'grocery_sources',
			{ id: same.id },
			{ amount: source.amount, unit: source.unit },
			null
		);
		sources = sources.map((s) => (s.id === same.id ? { ...s, ...source } : s));
	} else {
		tx.insert(
			'grocery_sources',
			{ id: newId(at + 1), item_id: id, ...source, created_at: at },
			null
		);
		sources = [...sources, { id: '', ...source }];
	}
	tx.update(
		'grocery_items',
		{ item_id: id },
		{ ...total(sources), name_key: key, got_at: null, cleared_at: null, section: g.section },
		null,
		id
	);
	await tagItem(db, tx, id, g.tags ?? []);
	await tx.commit(db);
	return id;
}

/** Puts a thing in the basket, or takes it back out. */
export async function setGot(db: Db, deviceId: string, id: string, got: boolean): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('grocery_items', { item_id: id }, { got_at: got ? tx.at : null }, null, id);
	await tx.commit(db);
}

/** Says where a thing is in the store. It is remembered for the next time the thing is added. */
export async function setSection(
	db: Db,
	deviceId: string,
	id: string,
	section: string
): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('grocery_items', { item_id: id }, { section }, null, id);
	await tx.commit(db);
}

export interface GroceryPatch {
	name?: string;
	/** The amount as it should read on the list. null: no amount. */
	amount?: number | null;
	unit?: string;
	section?: string;
	/** The tags it has from now on. They replace the ones it had. */
	tags?: string[];
}

/**
 * Changes a thing on the list: its name, its amount, its tags, or where it is in the store.
 * The amount that is typed is what the list shows. What recipes need stays as it is, so
 * taking a recipe off later still takes off the right amount.
 */
export async function updateGrocery(
	db: Db,
	deviceId: string,
	id: string,
	patch: GroceryPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const name = patch.name?.replace(/\s+/g, ' ').trim();
	if (name) tx.update('items', { id }, { title: name }, id);
	const row: Record<string, string | number | null | undefined> = {
		name_key: name ? nameKey(name) : undefined,
		section: patch.section
	};
	if (patch.amount !== undefined) {
		const unit = patch.amount === null ? '' : (patch.unit ?? '');
		row.amount = patch.amount;
		row.unit = unit;
		// The part that was typed by hand is the amount less what the recipes need in that unit.
		const sources = await db.query<SourceRow>(LIVE_SOURCES_SQL, [id]);
		const fromRecipes = sources
			.filter((s) => s.recipe_title !== '' && s.amount !== null && s.unit === unit)
			.reduce((sum, s) => sum + s.amount!, 0);
		const byHand = patch.amount === null ? null : Math.max(0, patch.amount - fromRecipes);
		// A thing that was typed in twice has two such parts. The amount typed now replaces them all.
		const [own, ...more] = sources.filter((s) => s.recipe_title === '');
		for (const s of more) tx.update('grocery_sources', { id: s.id }, { deleted_at: tx.at }, null);
		if (own) tx.update('grocery_sources', { id: own.id }, { amount: byHand, unit }, null);
		else if (byHand) {
			tx.insert(
				'grocery_sources',
				{ id: newId(tx.at), item_id: id, amount: byHand, unit, created_at: tx.at },
				null
			);
		}
	}
	tx.update('grocery_items', { item_id: id }, row, null, id);
	if (patch.tags) {
		// Take away every tag link, then put back the ones that stay.
		tx.raw(
			'UPDATE item_tags SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
			[tx.at, id],
			['item_tags']
		);
		await tagItem(db, tx, id, patch.tags);
	}
	if (tx.stmts.length === 0) return;
	await tx.commit(db);
}

function putAway(tx: Tx, id: string): void {
	tx.update('grocery_items', { item_id: id }, { cleared_at: tx.at }, null, id);
	tx.update('items', { id }, { deleted_at: tx.at }, id);
	tx.raw(
		'UPDATE grocery_sources SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
		[tx.at, id],
		['grocery_sources']
	);
}

/** Takes a thing off the list. */
export async function removeGrocery(db: Db, deviceId: string, id: string): Promise<void> {
	const tx = new Tx(deviceId);
	putAway(tx, id);
	await tx.commit(db);
}

/** Clears the basket: everything that was got goes away. Returns how many things that was. */
export async function clearBasket(db: Db, deviceId: string): Promise<number> {
	const got = await db.query<{ id: string }>(
		`SELECT i.id FROM items i JOIN grocery_items g ON g.item_id = i.id
		WHERE i.deleted_at IS NULL AND g.cleared_at IS NULL AND g.got_at IS NOT NULL`
	);
	const tx = new Tx(deviceId);
	for (const g of got) putAway(tx, g.id);
	await tx.commit(db);
	return got.length;
}

export interface NewRecipe {
	/** The note or saved item the recipe is in, when it is in one. */
	itemId?: string | null;
	title: string;
	serves: number;
	things: Ingredient[];
}

/**
 * A name for a pasted recipe that was given none: "Pasted recipe", then "Pasted recipe 2", and
 * so on, the first that no recipe on the list has. Recipes are told apart by name, so two
 * with the same name would be taken for one.
 */
async function freeRecipeName(db: Db): Promise<string> {
	const taken = new Set(
		(await db.query<{ title: string }>(LIST_RECIPES_SQL)).map((r) => r.title.toLowerCase())
	);
	for (let n = 1; ; n++) {
		const name = n === 1 ? 'Pasted recipe' : `Pasted recipe ${n}`;
		if (!taken.has(name.toLowerCase())) return name;
	}
}

/** Puts the things of a recipe on the list. Returns how many things it put there. */
export async function addRecipe(db: Db, deviceId: string, r: NewRecipe): Promise<number> {
	let n = 0;
	const at = Date.now();
	const title = r.title.trim() || (await freeRecipeName(db));
	for (const t of r.things) {
		const id = await addGrocery(db, deviceId, {
			name: t.name,
			amount: t.amount,
			unit: t.unit,
			recipe: { itemId: r.itemId, title, serves: r.serves },
			at: at + n
		});
		if (id) n++;
	}
	return n;
}

/**
 * Takes a recipe off the list. A thing that only this recipe needed goes with it.
 * A thing that something else needs too stays, with the smaller amount.
 */
export async function takeOffRecipe(db: Db, deviceId: string, title: string): Promise<void> {
	const rows = await db.query<{ id: string; item_id: string }>(
		`SELECT s.id, s.item_id FROM grocery_sources s JOIN grocery_items g ON g.item_id = s.item_id
		WHERE s.recipe_title = ? AND s.deleted_at IS NULL AND g.cleared_at IS NULL`,
		[title]
	);
	const tx = new Tx(deviceId);
	for (const r of rows) {
		const rest = (await db.query<SourceRow>(LIVE_SOURCES_SQL, [r.item_id])).filter(
			(s) => s.id !== r.id
		);
		if (rest.length === 0) {
			putAway(tx, r.item_id);
		} else {
			tx.update('grocery_sources', { id: r.id }, { deleted_at: tx.at }, null);
			tx.update('grocery_items', { item_id: r.item_id }, total(rest), null, r.item_id);
		}
	}
	await tx.commit(db);
}

/**
 * For the recipe import: what the list already has for an ingredient.
 * null when it is not on the list.
 */
export function onListAlready(name: string, list: readonly GroceryRow[]): GroceryRow | null {
	const key = nameKey(name);
	return list.find((i) => i.got_at === null && nameKey(i.title) === key) ?? null;
}
