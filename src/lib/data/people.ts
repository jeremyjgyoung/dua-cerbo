// People and sharing.
// A person is a name in your own list. A mention links an item to a person and
// makes it findable. It gives that person no access.
// Sharing is a separate table (`shares`). It is empty until accounts exist, but
// every screen that says what is shared reads it, so there is one source of truth.
// A share is of one item or of a whole space, the other side can edit or only read, and it
// goes one of two ways: you share with a person, or a person shares with you.
// A person is the same in every space. The mentions and the shares that are listed and
// counted here are the ones of the space that is open, because they are read through `items`.

import type { ItemKind } from '#lib/design/kinds.js';
import type { Db } from '#lib/db/driver.js';
import { Tx, type Row } from '#lib/db/tx.js';
import { shortDay, type Day } from '#lib/utils/dates.js';

export interface PersonRow {
	id: string;
	handle: string;
	name: string;
	email: string | null;
	account_id: string | null;
	created_at: number;
	/** How many items mention this person. */
	n: number;
	/** When the first of those items was made. */
	first_at: number | null;
}

const PERSON_SELECT = `
SELECT p.id, p.handle, p.name, p.email, p.account_id, p.created_at,
	COUNT(i.id) AS n, MIN(i.created_at) AS first_at
FROM people p
LEFT JOIN item_people ip ON ip.person_id = p.id AND ip.deleted_at IS NULL
LEFT JOIN items i ON i.id = ip.item_id AND i.deleted_at IS NULL
WHERE p.deleted_at IS NULL`;

export const PERSON_SQL = `${PERSON_SELECT} AND p.handle = ? GROUP BY p.id`;

/** The people mentioned most in this space, for the sidebar. */
export const PEOPLE_TOP_SQL = `${PERSON_SELECT} GROUP BY p.id HAVING COUNT(i.id) > 0 ORDER BY n DESC, p.handle LIMIT ?`;

export const PEOPLE_TABLES = ['people', 'item_people', 'items'] as const;

export interface MentionRow {
	id: string;
	kind: ItemKind;
	title: string;
	body: string;
	updated_at: number;
	done_at: number | null;
	due_day: Day | null;
	due_time: string | null;
	event_day: Day | null;
	event_time: string | null;
	journal_day: Day | null;
	/** 1 when somebody else can see the item: it is shared, or what it is in is, or its space. */
	shared: number;
}

/** Every item that mentions one person. */
export const MENTIONS_SQL = `
SELECT i.id, i.kind, i.title, substr(i.body, 1, 160) AS body, i.updated_at,
	t.done_at, t.due_day, t.due_time,
	e.day AS event_day, e.time AS event_time,
	j.day AS journal_day,
	EXISTS (SELECT 1 FROM shares s WHERE s.deleted_at IS NULL
		AND (s.item_id IN (i.id, i.parent_id, t.project_id) OR s.space_id = i.space_id)) AS shared
FROM people p
JOIN item_people ip ON ip.person_id = p.id AND ip.deleted_at IS NULL
JOIN items i ON i.id = ip.item_id AND i.deleted_at IS NULL
LEFT JOIN todos t ON t.item_id = i.id
LEFT JOIN events e ON e.item_id = i.id
LEFT JOIN journals j ON j.item_id = i.id
WHERE p.handle = ?
ORDER BY i.updated_at DESC`;

export const MENTION_TABLES = [
	'people',
	'item_people',
	'shares',
	'items',
	'todos',
	'events',
	'journals'
] as const;

export interface ShareRow {
	id: string;
	/** What the other side can do. For something shared with you, what you can do. */
	role: 'view' | 'edit';
	/** 1: it is yours and the person may see it. 0: it is the person's, shared with you. */
	from_me: number;
	item_id: string;
	kind: ItemKind;
	title: string;
	handle: string;
	name: string;
}

const SHARE_SELECT = `
SELECT s.id, s.role, s.from_me, i.id AS item_id, i.kind, i.title, p.handle, p.name
FROM shares s
JOIN items i ON i.id = s.item_id AND i.deleted_at IS NULL
JOIN people p ON p.id = s.person_id AND p.deleted_at IS NULL
WHERE s.deleted_at IS NULL`;

/** Every item of this space that is shared, by person: yours first, then what is shared with you. */
export const SHARES_SQL = `${SHARE_SELECT} ORDER BY s.from_me DESC, p.name, i.updated_at DESC`;
export const SHARES_WITH_SQL = `${SHARE_SELECT} AND p.handle = ? ORDER BY s.from_me DESC, i.updated_at DESC`;
export const SHARE_COUNT_SQL = `SELECT COUNT(*) AS n FROM (${SHARE_SELECT})`;

/**
 * Who can see one item, one row for each person. A person can see it when the item is shared
 * with them, when something it is in is (its project, the to-do it is a step of, the note it
 * was written in), or when its whole space is. If more than one of those holds, the row says
 * the most that person can do.
 */
export const SHARES_OF_ITEM_SQL = `
WITH RECURSIVE up (id) AS (
	SELECT ?1
	UNION
	SELECT i.parent_id FROM up JOIN items i ON i.id = up.id WHERE i.parent_id IS NOT NULL
	UNION
	SELECT t.project_id FROM up JOIN todos t ON t.item_id = up.id WHERE t.project_id IS NOT NULL
)
SELECT MIN(s.id) AS id,
	CASE WHEN SUM(s.role = 'edit') > 0 THEN 'edit' ELSE 'view' END AS role,
	s.from_me, i.id AS item_id, i.kind, i.title, p.handle, p.name
FROM items i
JOIN shares s ON s.deleted_at IS NULL
	AND (s.item_id IN (SELECT id FROM up) OR s.space_id = i.space_id)
JOIN people p ON p.id = s.person_id AND p.deleted_at IS NULL
WHERE i.id = ?1 AND i.deleted_at IS NULL
GROUP BY p.id, s.from_me
ORDER BY s.from_me, p.name`;
export const SHARE_TABLES = ['shares', 'items', 'todos', 'people'] as const;

/** The letter shown in a person's round mark. */
export const initial = (name: string): string => (name.trim().charAt(0) || '?').toUpperCase();

/** A short "when" for a mention: its due day, its time, or the day it was done. */
export function mentionWhen(m: MentionRow, today: Day, dayOf: (ms: number) => Day): string {
	const day = (d: Day) => (d === today ? 'today' : shortDay(d));
	if (m.kind === 'todo') {
		if (m.done_at !== null) return `done ${day(dayOf(m.done_at))}`;
		if (!m.due_day) return 'someday';
		return m.due_time ? `${day(m.due_day)} ${m.due_time}` : day(m.due_day);
	}
	if (m.kind === 'event' && m.event_day) {
		return m.event_time ? `${day(m.event_day)} ${m.event_time}` : day(m.event_day);
	}
	if (m.kind === 'journal') return '';
	return day(dayOf(m.updated_at));
}

/** "Sam", "Sam and Priya", "Sam, Priya and Marta". */
export function nameList(names: string[]): string {
	if (names.length <= 1) return names[0] ?? '';
	return `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}`;
}

type Access = Pick<ShareRow, 'role' | 'from_me'>;

/** What a share lets the other side do, or lets you do when it is shared with you. */
export function roleText(s: Access): string {
	if (s.role === 'view') return 'read only';
	return s.from_me ? 'can edit' : 'you can edit';
}

/**
 * The one sentence that says who can see an item, or a space when `what` names it.
 * Something of another person's says so first: then you are not its owner.
 */
export function shareText(
	shares: readonly (Access & Pick<ShareRow, 'name'>)[],
	what = 'this'
): string {
	if (shares.length === 0) return 'Private, only you';
	const theirs = shares.filter((s) => !s.from_me);
	if (theirs.length) {
		const role = theirs.every((s) => s.role === 'edit') ? 'you can edit' : 'read only';
		const verb = theirs.length === 1 ? 'shares' : 'share';
		return `${nameList(theirs.map((s) => s.name))} ${verb} ${what} with you · ${role}`;
	}
	const same = shares.every((s) => s.role === shares[0].role);
	if (same) return `Shared with ${nameList(shares.map((s) => s.name))} · ${roleText(shares[0])}`;
	return `Shared with ${nameList(shares.map((s) => `${s.name} (${roleText(s)})`))}`;
}

export interface PersonPatch {
	name?: string;
	email?: string | null;
}

export async function updatePerson(
	db: Db,
	deviceId: string,
	id: string,
	patch: PersonPatch
): Promise<void> {
	const row: Row = {};
	if (patch.name !== undefined && patch.name.trim() !== '') row.name = patch.name.trim();
	if (patch.email !== undefined) row.email = patch.email?.trim() || null;
	const tx = new Tx(deviceId);
	tx.update('people', { id }, row, null, id);
	await tx.commit(db);
}

/**
 * Deletes a person from your list. Every mention of them is taken off its item, in every space,
 * and what was shared with them or by them is ended. The items themselves stay as they are.
 * Typing "@handle" again later puts the person back, with the name they had.
 */
export async function deletePerson(db: Db, deviceId: string, id: string): Promise<void> {
	const tx = new Tx(deviceId);
	tx.raw(
		'UPDATE item_people SET deleted_at = ? WHERE person_id = ? AND deleted_at IS NULL',
		[tx.at, id],
		['item_people']
	);
	tx.raw(
		'UPDATE shares SET deleted_at = ? WHERE person_id = ? AND deleted_at IS NULL',
		[tx.at, id],
		['shares']
	);
	tx.update('people', { id }, { deleted_at: tx.at }, null, id);
	await tx.commit(db);
}
