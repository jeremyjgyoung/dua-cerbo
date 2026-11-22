import { describe, expect, it } from 'vitest';
import { openTestDb } from '#lib/db/test-db.js';
import {
	BUYS_SQL,
	BUY_COUNT_SQL,
	BUY_SQL,
	addBuy,
	parseClip,
	parsePrice,
	priceText,
	sumText,
	updateBuy,
	type BuyRow
} from './buy';
import { NAV_COUNTS_SQL, type NavCounts } from './overview';
import { SOMEDAY_SQL, TODAY_SQL, UPCOMING_SQL, setDone, todayParams, type TodoRow } from './tasks';

const DEVICE = 'test-device';
const NOW = new Date(2026, 10, 20, 9, 24).getTime();
const TODAY = '2026-11-20'; // a Friday

describe('a price', () => {
	it('is read with or without a sign, and written back short', () => {
		expect(parsePrice('$129')).toEqual({ cents: 12900, currency: 'USD' });
		expect(parsePrice('129.5')).toEqual({ cents: 12950, currency: 'USD' });
		expect(parsePrice('€40')).toEqual({ cents: 4000, currency: 'EUR' });
		expect(parsePrice('36,90£')).toEqual({ cents: 3690, currency: 'GBP' });
		expect(parsePrice('cheap')).toBeNull();
		expect(priceText(12900)).toBe('$129');
		expect(priceText(12950)).toBe('$129.50');
		expect(priceText(4000, 'EUR')).toBe('€40');
		expect(priceText(null)).toBe('');
	});
});

describe('what is typed after /buy', () => {
	it('gives the name, the link, the price and the day to buy it by', () => {
		expect(parseClip('rain jacket $129 https://shop.example/jacket?c=1#top by wed', TODAY)).toEqual(
			{
				name: 'rain jacket',
				url: 'https://shop.example/jacket?c=1#top',
				price: { cents: 12900, currency: 'USD' },
				dueDay: '2026-11-25',
				dueWord: 'wed'
			}
		);
		// A number without a sign is part of the name, and "by" needs a day after it.
		expect(parseClip('hiking socks 3 pairs', TODAY)).toMatchObject({
			name: 'hiking socks 3 pairs',
			price: null,
			url: null,
			dueDay: undefined
		});
		expect(parseClip('a book by tolstoy', TODAY).name).toBe('a book by tolstoy');
		expect(parseClip('https://shop.example/lamp', TODAY)).toMatchObject({
			name: '',
			url: 'https://shop.example/lamp'
		});
	});
});

describe('clips', () => {
	it('keep a price, a shop and a state, and are found again', async () => {
		const db = await openTestDb();
		const id = (await addBuy(db, DEVICE, {
			title: 'Film camera for Sam',
			url: 'https://www.lumen.example/camera',
			priceCents: 18500,
			state: 'decided',
			dueDay: '2026-12-11',
			tags: ['gift'],
			people: ['sam'],
			note: 'Takes 35 mm film.',
			at: NOW
		}))!;
		// With only a link, the name is the site.
		await addBuy(db, DEVICE, { title: '', url: 'https://kiln.example/pan', at: NOW + 1 });
		expect(await addBuy(db, DEVICE, { title: '  ' })).toBeNull();

		const [camera] = await db.query<BuyRow>(BUY_SQL, [id]);
		expect(camera).toMatchObject({
			title: 'Film camera for Sam',
			shop: 'lumen.example',
			price_cents: 18500,
			state: 'decided',
			due_day: '2026-12-11',
			tags: 'gift',
			people: 'sam',
			body: 'Takes 35 mm film.'
		});
		const all = await db.query<BuyRow>(BUYS_SQL);
		expect(all.map((b) => b.title)).toEqual(['Film camera for Sam', 'kiln.example']);
		expect(sumText(all)).toBe('$185');

		await updateBuy(db, DEVICE, id, { state: 'thinking', price_cents: 17900, due_day: null });
		const [after] = await db.query<BuyRow>(BUY_SQL, [id]);
		expect([after.state, after.price_cents, after.due_day]).toEqual(['thinking', 17900, null]);
	});

	it('show on a day only when they have one, and never count as tasks', async () => {
		const db = await openTestDb();
		const mat = (await addBuy(db, DEVICE, { title: 'Standing desk mat', at: NOW }))!;
		const gift = (await addBuy(db, DEVICE, { title: 'A gift', dueDay: TODAY, at: NOW }))!;
		await addBuy(db, DEVICE, { title: 'Later gift', dueDay: '2026-11-23', at: NOW });

		const today = await db.query<TodoRow>(TODAY_SQL, todayParams(TODAY));
		expect(today.map((t) => [t.title, t.kind])).toEqual([['A gift', 'buy']]);
		const week = await db.query<TodoRow>(UPCOMING_SQL, [TODAY, '2026-11-26']);
		expect(week.map((t) => t.title)).toEqual(['Later gift']);
		expect(await db.query(SOMEDAY_SQL)).toEqual([]);
		expect((await db.query<NavCounts>(NAV_COUNTS_SQL))[0].tasks).toBe(0);
		expect(await db.query(BUY_COUNT_SQL)).toEqual([{ n: 3 }]);

		// Bought is the same as done.
		await setDone(db, DEVICE, gift, true);
		await setDone(db, DEVICE, mat, true);
		expect(await db.query(BUY_COUNT_SQL)).toEqual([{ n: 1 }]);
		expect((await db.query<BuyRow>(BUY_SQL, [mat]))[0].done_at).not.toBeNull();
	});
});
