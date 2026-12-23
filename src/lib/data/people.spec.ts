import { describe, expect, it } from 'vitest';
import { openTestDb } from '#lib/db/test-db.js';
import { toDay } from '#lib/utils/dates.js';
import { addItem } from './add';
import {
	MENTIONS_SQL,
	PEOPLE_TOP_SQL,
	PERSON_SQL,
	SHARES_WITH_SQL,
	SHARE_COUNT_SQL,
	initial,
	mentionWhen,
	nameList,
	roleText,
	shareText,
	deletePerson,
	updatePerson,
	type MentionRow,
	type PersonRow,
	type ShareRow
} from './people';

const NOW = new Date(2026, 10, 20, 9, 24).getTime(); // Friday 20 November 2026
const TODAY = '2026-11-20';
const DEVICE = 'test-device';
const dayOf = (ms: number) => toDay(new Date(ms));

async function withMentions() {
	const db = await openTestDb();
	await addItem(db, DEVICE, {
		kind: 'todo',
		title: 'Call about the trip',
		people: ['sam'],
		day: '2026-11-21',
		time: '17:30',
		at: NOW
	});
	await addItem(db, DEVICE, {
		kind: 'event',
		title: 'Dinner',
		people: ['Sam', 'priya'],
		day: '2026-11-26',
		time: '19:00',
		at: NOW + 1
	});
	await addItem(db, DEVICE, {
		kind: 'journal',
		title: 'Long call today.',
		people: ['sam'],
		at: NOW + 2
	});
	await addItem(db, DEVICE, { kind: 'note', title: 'Trip plan', people: ['sam'], at: NOW + 3 });
	return db;
}

describe('people', () => {
	it('lists every item that mentions a person, from every area', async () => {
		const db = await withMentions();
		const rows = await db.query<MentionRow>(MENTIONS_SQL, ['sam']);
		expect(rows.map((r) => r.kind).sort()).toEqual(['event', 'journal', 'note', 'todo']);
		const when = Object.fromEntries(rows.map((r) => [r.kind, mentionWhen(r, TODAY, dayOf)]));
		expect(when).toEqual({
			todo: 'Sat 21 17:30',
			event: 'Thu 26 19:00',
			journal: '',
			note: 'today'
		});
	});

	it('uses one person for the same handle, whatever the capitals, and counts mentions', async () => {
		const db = await withMentions();
		const top = await db.query<PersonRow>(PEOPLE_TOP_SQL, [5]);
		expect(top.map((p) => [p.handle, p.name, p.n])).toEqual([
			['sam', 'Sam', 4],
			['priya', 'Priya', 1]
		]);
		const [sam] = await db.query<PersonRow>(PERSON_SQL, ['SAM']);
		expect(sam.first_at).toBe(NOW);
	});

	it('does not count a deleted item as a mention', async () => {
		const db = await withMentions();
		await db.write([{ sql: "UPDATE all_items SET deleted_at = 1 WHERE kind = 'note'" }], ['items']);
		const [sam] = await db.query<PersonRow>(PERSON_SQL, ['sam']);
		expect(sam.n).toBe(3);
	});

	it('renames a person and stores an email', async () => {
		const db = await withMentions();
		const [sam] = await db.query<PersonRow>(PERSON_SQL, ['sam']);
		await updatePerson(db, DEVICE, sam.id, { name: ' Samira ', email: 'sam@example.com' });
		const [after] = await db.query<PersonRow>(PERSON_SQL, ['sam']);
		expect(after).toMatchObject({ name: 'Samira', email: 'sam@example.com', handle: 'sam' });
		await updatePerson(db, DEVICE, sam.id, { name: '   ', email: '' });
		const [last] = await db.query<PersonRow>(PERSON_SQL, ['sam']);
		expect(last).toMatchObject({ name: 'Samira', email: null });
	});

	it('deletes a person: the mentions go, the items stay, and a new mention brings them back', async () => {
		const db = await withMentions();
		const [sam] = await db.query<PersonRow>(PERSON_SQL, ['sam']);
		await updatePerson(db, DEVICE, sam.id, { name: 'Samira' });
		const items = async () =>
			(await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM items WHERE deleted_at IS NULL'))[0]
				.n;
		const before = await items();

		await deletePerson(db, DEVICE, sam.id);
		expect(await db.query(PERSON_SQL, ['sam'])).toEqual([]);
		expect(await db.query(MENTIONS_SQL, ['sam'])).toEqual([]);
		expect(await items()).toBe(before);
		// The other person of the dinner is still mentioned there.
		expect((await db.query<MentionRow>(MENTIONS_SQL, ['priya'])).map((m) => m.title)).toEqual([
			'Dinner'
		]);

		// Mentioned again: the same person, with the name they had, and only the new mention.
		await addItem(db, DEVICE, { kind: 'todo', title: 'Send the photos', people: ['sam'] });
		const [back] = await db.query<PersonRow>(PERSON_SQL, ['sam']);
		expect(back).toMatchObject({ id: sam.id, name: 'Samira', n: 1 });
	});
});

describe('sharing', () => {
	it('is empty: a mention does not share anything', async () => {
		const db = await withMentions();
		expect(await db.query<ShareRow>(SHARES_WITH_SQL, ['sam'])).toEqual([]);
		expect(await db.query(SHARE_COUNT_SQL)).toEqual([{ n: 0 }]);
	});

	it('says in one sentence who can see an item', () => {
		const mine = (name: string, role: 'view' | 'edit') => ({ name, role, from_me: 1 });
		expect(shareText([])).toBe('Private, only you');
		expect(shareText([mine('Sam', 'view')])).toBe('Shared with Sam · read only');
		expect(shareText([mine('Sam', 'edit'), mine('Priya', 'edit')])).toBe(
			'Shared with Sam and Priya · can edit'
		);
		// If one person can only read, the sentence says who can do what.
		expect(shareText([mine('Sam', 'edit'), mine('Priya', 'view')])).toBe(
			'Shared with Sam (can edit) and Priya (read only)'
		);
	});

	it('says whose it is when another person shares it with you', () => {
		expect(shareText([{ name: 'Sam', role: 'view', from_me: 0 }])).toBe(
			'Sam shares this with you · read only'
		);
		expect(shareText([{ name: 'Sam', role: 'edit', from_me: 0 }], 'this space')).toBe(
			'Sam shares this space with you · you can edit'
		);
		expect(roleText({ role: 'edit', from_me: 1 })).toBe('can edit');
		expect(roleText({ role: 'edit', from_me: 0 })).toBe('you can edit');
		expect(roleText({ role: 'view', from_me: 0 })).toBe('read only');
	});
});

describe('small helpers', () => {
	it('make the round mark and the list of names', () => {
		expect(initial('sam')).toBe('S');
		expect(initial('  ')).toBe('?');
		expect(nameList(['Sam', 'Priya', 'Marta'])).toBe('Sam, Priya and Marta');
	});
});
