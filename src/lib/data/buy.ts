// To buy: things clipped to buy later, with a price, a shop and a link.
// A clip is an item of kind 'buy' with a to-do row: its day is "buy by", and done means bought.
// The app cannot read a web page yet, so the name and the price are typed, and the link is kept.

import type { Db } from '#lib/db/driver.js';
import { Tx, type Row } from '#lib/db/tx.js';
import { addDays, dayFromDateWords, isoWeekday, type Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';
import { PEOPLE_COL, TAGS_COL, mentionPeople, tagItem } from './refs';
import { hostOf } from './saved';

export type BuyState = 'thinking' | 'decided';

export interface BuyRow {
	id: string;
	title: string;
	/** A note about it. */
	body: string;
	created_at: number;
	/** Not null when it was bought. */
	done_at: number | null;
	/** The day to buy it by. */
	due_day: Day | null;
	tags: string | null;
	people: string | null;
	url: string | null;
	price_cents: number | null;
	currency: string;
	shop: string;
	state: BuyState;
}

const SELECT = `
SELECT i.id, i.title, i.body, i.created_at, t.done_at, t.due_day,
	${TAGS_COL} AS tags, ${PEOPLE_COL} AS people,
	b.url, b.price_cents, b.currency, b.shop, b.state
FROM items i JOIN buys b ON b.item_id = i.id JOIN todos t ON t.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'buy'`;

export const BUY_TABLES = [
	'items',
	'buys',
	'todos',
	'item_tags',
	'tags',
	'item_people',
	'people'
] as const;

/** Every clip: the ones with a day first, nearest day first, then the newest. */
export const BUYS_SQL = `${SELECT}
ORDER BY (t.due_day IS NULL), t.due_day, i.created_at DESC, i.n DESC`;
export const BUY_SQL = `${SELECT} AND i.id = ?`;

export const BUY_COUNT_SQL = `
SELECT COUNT(*) AS n FROM items i JOIN todos t ON t.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'buy' AND t.done_at IS NULL`;

const SIGNS: Record<string, string> = { $: 'USD', '€': 'EUR', '£': 'GBP' };
const SIGN_OF: Record<string, string> = { USD: '$', EUR: '€', GBP: '£' };

/** "$129", "129.50", "€40": a price as cents and a currency. null when the text is no price. */
export function parsePrice(text: string): { cents: number; currency: string } | null {
	const m = /^\s*([$€£])?\s*(\d{1,7})(?:[.,](\d{1,2}))?\s*([$€£])?\s*$/.exec(text);
	if (!m) return null;
	const cents = Number(m[2]) * 100 + Number((m[3] ?? '0').padEnd(2, '0'));
	return { cents, currency: SIGNS[m[1] ?? m[4] ?? '$'] };
}

/** "$129", "$129.50", "€40". Empty when there is no price. */
export function priceText(cents: number | null, currency = 'USD'): string {
	if (cents === null) return '';
	const whole = Math.floor(cents / 100);
	const rest = cents % 100;
	return `${SIGN_OF[currency] ?? currency + ' '}${whole}${rest ? '.' + String(rest).padStart(2, '0') : ''}`;
}

/** The prices of some clips, added up, one total for each currency: "$233" or "$233 + €40". */
export function sumText(rows: readonly BuyRow[]): string {
	const sums = new Map<string, number>();
	for (const r of rows) {
		if (r.price_cents !== null) sums.set(r.currency, (sums.get(r.currency) ?? 0) + r.price_cents);
	}
	return [...sums].map(([currency, cents]) => priceText(cents, currency)).join(' + ');
}

export interface Clip {
	name: string;
	url: string | null;
	price: { cents: number; currency: string } | null;
	/** undefined: no "by" word was typed. */
	dueDay: Day | undefined;
	dueWord: string | null;
}

const URL_RE = /(^|\s)(https?:\/\/\S+)/i;
const PRICE_RE = /(^|\s)([$€£]\d{1,7}(?:[.,]\d{1,2})?|\d{1,7}(?:[.,]\d{1,2})?[$€£])(?=\s|$)/;
const BY_RE =
	/(^|\s)by\s+(today|tomorrow|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?=\s|$)/i;
// "by 11 dec", "by dec 11", "by 3rd of march"
const BY_DATE_RE =
	/(^|\s)by\s+(\d{1,2}(?:st|nd|rd|th)?\s+(?:of\s+)?[a-z]{3,9}|[a-z]{3,9}\s+\d{1,2}(?:st|nd|rd|th)?)(?=\s|$)/i;
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/**
 * What is typed after "/buy": a link, a price with its sign, "by friday", and the name.
 * "/buy rain jacket $129 https://shop.example/jacket by fri"
 */
export function parseClip(text: string, today: Day): Clip {
	let rest = ' ' + text;
	const take = (re: RegExp) => {
		const m = re.exec(rest);
		if (m) rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
		return m;
	};
	const url = take(URL_RE);
	const price = take(PRICE_RE);
	// A date first ("by 11 dec"), then a day word ("by fri"). Words after "by" that are neither
	// stay in the name: "a book by Dec Smith" is not a date unless a number follows.
	const dateWords = BY_DATE_RE.exec(rest);
	const date = dateWords ? dayFromDateWords(dateWords[2].replace(/\s+of\s+/i, ' '), today) : null;
	if (dateWords && date) {
		rest = rest.slice(0, dateWords.index) + ' ' + rest.slice(dateWords.index + dateWords[0].length);
		return {
			name: rest.replace(/\s+/g, ' ').trim(),
			url: url ? url[2] : null,
			price: price ? parsePrice(price[2]) : null,
			dueDay: date,
			dueWord: dateWords[2].toLowerCase().replace(/\s+/g, ' ')
		};
	}
	const by = take(BY_RE);
	let dueDay: Day | undefined;
	if (by) {
		const w = by[2].toLowerCase();
		if (w === 'today') dueDay = today;
		else if (w === 'tomorrow') dueDay = addDays(today, 1);
		else {
			const target = WEEKDAYS.indexOf(w.slice(0, 3)) + 1;
			dueDay = addDays(today, (target - isoWeekday(today) + 7) % 7 || 7);
		}
	}
	return {
		name: rest.replace(/\s+/g, ' ').trim(),
		url: url ? url[2] : null,
		price: price ? parsePrice(price[2]) : null,
		dueDay,
		dueWord: by ? by[2].toLowerCase() : null
	};
}

export interface NewBuy {
	title: string;
	note?: string;
	url?: string | null;
	priceCents?: number | null;
	currency?: string;
	/** Without one it is the site the link is on. */
	shop?: string;
	state?: BuyState;
	dueDay?: Day | null;
	tags?: string[];
	people?: string[];
	at?: number;
}

export async function addBuy(db: Db, deviceId: string, b: NewBuy): Promise<string | null> {
	const url = b.url?.trim() || null;
	const title = b.title.trim() || (url ? hostOf(url) : '');
	if (!title) return null;
	const at = b.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const id = newId(at);
	tx.insert(
		'items',
		{ id, kind: 'buy', title, body: b.note?.trim() ?? '', created_at: at, updated_at: at },
		id
	);
	tx.insert('todos', { item_id: id, due_day: b.dueDay ?? null }, id);
	tx.insert(
		'buys',
		{
			item_id: id,
			url,
			price_cents: b.priceCents ?? null,
			currency: b.currency ?? 'USD',
			shop: b.shop?.trim() || (url ? hostOf(url) : ''),
			state: b.state ?? 'thinking'
		},
		id
	);
	await tagItem(db, tx, id, b.tags ?? []);
	await mentionPeople(db, tx, id, b.people ?? []);
	await tx.commit(db);
	return id;
}

export interface BuyPatch {
	title?: string;
	body?: string;
	url?: string | null;
	price_cents?: number | null;
	currency?: string;
	shop?: string;
	state?: BuyState;
	due_day?: Day | null;
	tags?: string[];
	/** The handles of the people it is for. An empty list takes them all off. */
	people?: string[];
}

/**
 * Clips that a search for some text should also find: by the shop and by the link, which are
 * not in the text that the search index holds. The parameter is a LIKE pattern, twice.
 */
export const BUY_FIND_SQL = `
SELECT i.id, i.kind, i.title, substr(i.body, 1, 140) AS body, NULL AS day
FROM items i JOIN buys b ON b.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'buy'
	AND (b.shop LIKE ? ESCAPE '\\' OR b.url LIKE ? ESCAPE '\\')
ORDER BY i.created_at DESC
LIMIT 4`;

export async function updateBuy(
	db: Db,
	deviceId: string,
	id: string,
	patch: BuyPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const item: Row = {};
	if (patch.title !== undefined) item.title = patch.title;
	if (patch.body !== undefined) item.body = patch.body;
	tx.update('items', { id }, item, id);
	const buy: Row = {};
	for (const key of ['url', 'price_cents', 'currency', 'shop', 'state'] as const) {
		if (patch[key] !== undefined) buy[key] = patch[key];
	}
	tx.update('buys', { item_id: id }, buy, id);
	if (patch.due_day !== undefined)
		tx.update('todos', { item_id: id }, { due_day: patch.due_day }, id);
	if (patch.tags) {
		tx.raw(
			'UPDATE item_tags SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
			[tx.at, id],
			['item_tags']
		);
		await tagItem(db, tx, id, patch.tags);
	}
	if (patch.people) {
		tx.raw(
			'UPDATE item_people SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
			[tx.at, id],
			['item_people']
		);
		await mentionPeople(db, tx, id, patch.people);
	}
	if (tx.stmts.length === 0) return;
	await tx.commit(db);
}
