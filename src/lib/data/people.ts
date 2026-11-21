// People and sharing.
// A person is a name in your own list. A mention links an item to a person and
// makes it findable. It gives that person no access.
// Sharing is a separate table (`shares`). It is empty until accounts exist, but
// every screen that says what is shared reads it, so there is one source of truth.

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

/** The people mentioned most, for the sidebar. */
export const PEOPLE_TOP_SQL = `${PERSON_SELECT} GROUP BY p.id ORDER BY n DESC, p.handle LIMIT ?`;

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
}

/** Every item that mentions one person. */
export const MENTIONS_SQL = `
SELECT i.id, i.kind, i.title, substr(i.body, 1, 160) AS body, i.updated_at,
	t.done_at, t.due_day, t.due_time,
	e.day AS event_day, e.time AS event_time,
	j.day AS journal_day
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
	'items',
	'todos',
	'events',
	'journals'
] as const;

export interface ShareRow {
	id: string;
	role: 'view' | 'edit';
	item_id: string;
	kind: ItemKind;
	title: string;
	handle: string;
	name: string;
}

const SHARE_SELECT = `
SELECT s.id, s.role, i.id AS item_id, i.kind, i.title, p.handle, p.name
FROM shares s
JOIN items i ON i.id = s.item_id AND i.deleted_at IS NULL
JOIN people p ON p.id = s.person_id AND p.deleted_at IS NULL
WHERE s.deleted_at IS NULL`;

/** Everything that is shared, by person. */
export const SHARES_SQL = `${SHARE_SELECT} ORDER BY p.name, i.updated_at DESC`;
export const SHARES_WITH_SQL = `${SHARE_SELECT} AND p.handle = ? ORDER BY i.updated_at DESC`;
export const SHARES_OF_ITEM_SQL = `${SHARE_SELECT} AND i.id = ? ORDER BY p.name`;
export const SHARE_COUNT_SQL = `SELECT COUNT(*) AS n FROM (${SHARE_SELECT})`;
export const SHARE_TABLES = ['shares', 'items', 'people'] as const;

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

/** The one sentence that says who can see an item. */
export function shareText(shares: readonly Pick<ShareRow, 'name' | 'role'>[]): string {
	if (shares.length === 0) return 'Private, only you';
	const canEdit = shares.every((s) => s.role === 'edit');
	return `Shared with ${nameList(shares.map((s) => s.name))} · ${canEdit ? 'can edit' : 'can view'}`;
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
