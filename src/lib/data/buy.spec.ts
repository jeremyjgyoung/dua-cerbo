import { describe, expect, it } from 'vitest';
import { openTestDb } from '#lib/db/test-db.js';
import { dayFromDateWords } from '#lib/utils/dates.js';
import { PLAN_TODOS_SQL, type PlanTodoRow } from './calendar';
import { likeContains, type Hit } from './search';
import { TAGS_ALL_SQL, type TagRow } from './tags';
import {
	BUYS_SQL,
	BUY_COUNT_SQL,
	BUY_FIND_SQL,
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

describe('a date after "by"', () => {
	it('is the next such date, today or later', () => {
		expect(dayFromDateWords('11 dec', TODAY)).toBe('2026-12-11');
		expect(dayFromDateWords('Dec 11', TODAY)).toBe('2026-12-11');
		expect(dayFromDateWords('3rd march', TODAY)).toBe('2027-03-03');
		expect(dayFromDateWords('20 november', TODAY)).toBe(TODAY);
		expect(dayFromDateWords('19 nov', TODAY)).toBe('2027-11-19');
		expect(dayFromDateWords('31 feb', TODAY)).toBeNull();
		expect(dayFromDateWords('11 smith', TODAY)).toBeNull();
	});

	it('is read out of what is typed after /buy', () => {
		expect(parseClip('ski gloves $40 by 11 dec', TODAY)).toMatchObject({
			name: 'ski gloves',
			dueDay: '2026-12-11',
			dueWord: '11 dec'
		});
		expect(parseClip('gift for sam by dec 19 #gift', TODAY)).toMatchObject({
			dueDay: '2026-12-19'
		});
		expect(parseClip('lamp by 3rd of march', TODAY).dueDay).toBe('2027-03-03');
		// Words after "by" that are no date stay in the name.
		expect(parseClip('a book by 12 monkeys', TODAY)).toMatchObject({
			name: 'a book by 12 monkeys',
			dueDay: undefined
		});
		expect(parseClip('rain jacket by fri', TODAY).dueDay).toBe('2026-11-27');
	});
});

describe('a clip, beyond its own screen', () => {
	it('can be for someone, and that can be changed', async () => {
		const db = await openTestDb();
		const id = (await addBuy(db, DEVICE, { title: 'Scarf', people: ['sam'], at: NOW }))!;
		const people = async () => (await db.query<BuyRow>(BUY_SQL, [id]))[0].people;
		expect(await people()).toBe('sam');
		await updateBuy(db, DEVICE, id, { people: ['ana', 'sam'] });
		expect(await people()).toBe('ana sam');
		await updateBuy(db, DEVICE, id, { people: [] });
		expect(await people()).toBeNull();
		// A person who was taken off can be put back.
		await updateBuy(db, DEVICE, id, { people: ['sam'] });
		expect(await people()).toBe('sam');
	});

	it('is found by its shop and its link, counts for its tag, and is on the week', async () => {
		const db = await openTestDb();
		const id = (await addBuy(db, DEVICE, {
			title: 'Rain jacket',
			url: 'https://www.patagonia.com/product/torrentshell',
			dueDay: '2026-11-23',
			tags: ['gift'],
			at: NOW
		}))!;
		await addBuy(db, DEVICE, { title: 'Desk lamp', shop: 'Corner shop', at: NOW + 1 });
		const find = async (text: string) =>
			(await db.query<Hit>(BUY_FIND_SQL, [likeContains(text), likeContains(text)])).map(
				(h) => h.title
			);
		expect(await find('patagonia')).toEqual(['Rain jacket']);
		expect(await find('torrentshell')).toEqual(['Rain jacket']);
		expect(await find('corner')).toEqual(['Desk lamp']);
		expect(await find('nothing')).toEqual([]);

		const gift = (await db.query<TagRow>(TAGS_ALL_SQL)).find((t) => t.name === 'gift')!;
		expect([gift.total, gift.buy]).toEqual([1, 1]);

		const week = await db.query<PlanTodoRow>(PLAN_TODOS_SQL, ['2026-11-23', '2026-11-29']);
		expect(week.map((t) => [t.id, t.kind, t.due_time])).toEqual([[id, 'buy', null]]);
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
