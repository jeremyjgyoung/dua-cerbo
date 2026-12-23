// Spaces: one person can keep several, such as Personal and Work.
// Every item is in one space, and the app shows one space at a time: the one that is open.
// `items` holds only that space (see migration 0008), so the other areas need no rule of
// their own. This file is the one place that looks at every space.
// People are the same in every space. What is shared is listed for each space.

import type { Db } from '#lib/db/driver.js';
import { OPEN_SPACE, Tx } from '#lib/db/tx.js';
import { newId } from '#lib/utils/ids.js';
import { count } from '#lib/utils/words.js';
import { shareText, type ShareRow } from './people';
import { getCursor } from './time';

export interface SpaceRow {
	id: string;
	name: string;
	position: number;
	created_at: number;
	/** 1 for the space that is open. */
	open: number;
	/** Open to-dos that have a day: the same number the sidebar shows beside Tasks. */
	todos: number;
	notes: number;
	saved: number;
	/** Everything in the space, of any kind. */
	items: number;
	/** How many of its items you share with someone, and with how many people. */
	shared: number;
	shared_people: number;
	/** How many of its items are another person's, shared with you. */
	shared_in: number;
	/** Who the whole space is shared with or by: a JSON list of { name, role, from_me }. */
	access: string;
}

const IN_SPACE = `FROM all_items i WHERE i.space_id = s.id AND i.deleted_at IS NULL`;
const SHARED_IN_SPACE = `FROM shares sh
	JOIN all_items i ON i.id = sh.item_id AND i.deleted_at IS NULL
	JOIN people p ON p.id = sh.person_id AND p.deleted_at IS NULL
	WHERE i.space_id = s.id AND sh.deleted_at IS NULL`;

/** Every space, in the order they were made, with what each one holds. */
export const SPACES_SQL = `
SELECT s.id, s.name, s.position, s.created_at,
	(s.id = ${OPEN_SPACE}) AS open,
	(SELECT COUNT(*) FROM all_items i JOIN todos t ON t.item_id = i.id
		WHERE i.space_id = s.id AND i.deleted_at IS NULL AND i.kind = 'todo'
			AND t.repeat IS NULL AND t.done_at IS NULL AND t.due_day IS NOT NULL) AS todos,
	(SELECT COUNT(*) ${IN_SPACE} AND i.kind = 'note') AS notes,
	(SELECT COUNT(*) ${IN_SPACE} AND i.kind = 'saved') AS saved,
	(SELECT COUNT(*) ${IN_SPACE}) AS items,
	(SELECT COUNT(DISTINCT sh.item_id) ${SHARED_IN_SPACE} AND sh.from_me = 1) AS shared,
	(SELECT COUNT(DISTINCT sh.person_id) ${SHARED_IN_SPACE} AND sh.from_me = 1) AS shared_people,
	(SELECT COUNT(DISTINCT sh.item_id) ${SHARED_IN_SPACE} AND sh.from_me = 0) AS shared_in,
	(SELECT json_group_array(json_object('name', name, 'role', role, 'from_me', from_me)) FROM (
		SELECT p.name, sh.role, sh.from_me FROM shares sh
		JOIN people p ON p.id = sh.person_id AND p.deleted_at IS NULL
		WHERE sh.space_id = s.id AND sh.deleted_at IS NULL
		ORDER BY p.name)) AS access
FROM spaces s
WHERE s.deleted_at IS NULL
ORDER BY s.position, s.created_at, s.id`;

export const SPACE_TABLES = ['spaces', 'meta', 'items', 'todos', 'shares', 'people'] as const;

/** The name of the space that is open. */
export const OPEN_SPACE_SQL = `SELECT id, name FROM spaces WHERE id = ${OPEN_SPACE}`;

/** The most letters a name can have. It has to fit in the sidebar. */
export const NAME_MAX = 32;

/** A name as it is stored: no space at the ends, one space between words. */
export function cleanSpaceName(text: string): string {
	return text.trim().replace(/\s+/g, ' ').slice(0, NAME_MAX).trim();
}

/** The letter shown in a space's square mark. */
export const spaceMark = (name: string): string => (name.trim().charAt(0) || '?').toUpperCase();

/** What a space holds, in a few words. */
export function spaceText(s: Pick<SpaceRow, 'todos' | 'notes' | 'saved' | 'items'>): string {
	if (s.items === 0) return 'empty';
	const parts = [
		s.todos ? `${count(s.todos, 'to-do')} open` : '',
		s.notes ? count(s.notes, 'note') : '',
		s.saved ? `${s.saved} saved` : ''
	].filter(Boolean);
	return parts.length ? parts.join(' · ') : count(s.items, 'item');
}

type SpaceAccess = Pick<ShareRow, 'name' | 'role' | 'from_me'>;

/** Who the whole space is shared with, or who shares it with you. Empty for most spaces. */
export function spaceAccess(s: Pick<SpaceRow, 'access'>): SpaceAccess[] {
	try {
		return JSON.parse(s.access || '[]') as SpaceAccess[];
	} catch {
		return [];
	}
}

/** True when anything in the space, or the space itself, is seen by somebody else. */
export const spaceIsShared = (s: Pick<SpaceRow, 'shared' | 'shared_in' | 'access'>): boolean =>
	s.shared > 0 || s.shared_in > 0 || spaceAccess(s).length > 0;

/**
 * The one sentence that says who can see a space. A space that is shared as a whole says
 * with whom. Otherwise it counts the items in it that are shared, each way.
 */
export function spaceShareText(
	s: Pick<SpaceRow, 'shared' | 'shared_people' | 'shared_in' | 'access'>
): string {
	const whole = spaceAccess(s);
	if (whole.length) return shareText(whole, 'this space');
	const parts = [
		s.shared
			? `${count(s.shared, 'item')} shared with ${count(s.shared_people, 'person', 'people')}`
			: '',
		s.shared_in ? `${count(s.shared_in, 'item')} shared with you` : ''
	].filter(Boolean);
	return parts.length ? parts.join(' · ') : 'Private, only you';
}

const LIVE_SQL = `SELECT id, name, position FROM spaces WHERE deleted_at IS NULL ORDER BY position, created_at, id`;
type Live = { id: string; name: string; position: number };

const sameName = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/**
 * Adds a space. Returns its ID, or null when the name is empty or another space has it.
 * It is not opened: the caller decides that.
 */
export async function addSpace(
	db: Db,
	deviceId: string,
	name: string,
	at: number = Date.now()
): Promise<string | null> {
	const clean = cleanSpaceName(name);
	if (!clean) return null;
	const live = await db.query<Live>(LIVE_SQL);
	if (live.some((s) => sameName(s.name, clean))) return null;
	const id = newId(at);
	const tx = new Tx(deviceId, at);
	const last = Math.max(0, ...live.map((s) => s.position));
	tx.insert('spaces', { id, name: clean, position: last + 1, created_at: at }, null);
	await tx.commit(db);
	return id;
}

/** Gives a space a new name. Returns false, and changes nothing, when another space has it. */
export async function renameSpace(
	db: Db,
	deviceId: string,
	id: string,
	name: string
): Promise<boolean> {
	const clean = cleanSpaceName(name);
	if (!clean) return false;
	const live = await db.query<Live>(LIVE_SQL);
	const me = live.find((s) => s.id === id);
	if (!me || live.some((s) => s.id !== id && sameName(s.name, clean))) return false;
	if (me.name === clean) return true;
	const tx = new Tx(deviceId);
	tx.update('spaces', { id }, { name: clean }, null, id);
	await tx.commit(db);
	return true;
}

/**
 * Opens a space: from now on every screen shows what is in it.
 * Which space is open is kept on this device and is not a change to the data, so it is not logged.
 * Returns false when there is no such space.
 */
export async function openSpace(db: Db, id: string): Promise<boolean> {
	const found = await db.query(`SELECT 1 AS ok FROM spaces WHERE id = ? AND deleted_at IS NULL`, [
		id
	]);
	if (!found.length) return false;
	// Every answer on screen was about the other space, so every question is asked again.
	await db.write([{ sql: `UPDATE meta SET value = ? WHERE key = 'space'`, params: [id] }], ['*']);
	return true;
}

export type DeleteResult =
	| 'ok'
	/** There is always one space: the last one stays. */
	| 'last'
	/** The timer is on a to-do of this space. It has to be stopped first. */
	| 'timer'
	| 'gone';

/**
 * Deletes a space, and with it everything in it. As everywhere, nothing is removed: the space
 * is marked as deleted, and its items stay in the database where no screen reaches them.
 * If it was the open one, the first of the others is opened.
 */
export async function deleteSpace(db: Db, deviceId: string, id: string): Promise<DeleteResult> {
	const live = await db.query<Live>(LIVE_SQL);
	if (!live.some((s) => s.id === id)) return 'gone';
	if (live.length === 1) return 'last';
	const cursor = await getCursor(db);
	if (cursor) {
		const timed = await db.query(`SELECT 1 AS ok FROM all_items WHERE id = ? AND space_id = ?`, [
			cursor.itemId,
			id
		]);
		if (timed.length) return 'timer';
	}
	const open = await db.query<{ id: string }>(OPEN_SPACE_SQL);
	if (open[0]?.id === id) await openSpace(db, live.find((s) => s.id !== id)!.id);
	const tx = new Tx(deviceId);
	tx.update('spaces', { id }, { deleted_at: tx.at }, null, id);
	await tx.commit(db);
	return 'ok';
}

/** The spaces to choose from, by name. `title` is the name, so the name matchers can read it. */
export const SPACE_CHOICES_SQL = `
SELECT id, name AS title, (id = ${OPEN_SPACE}) AS open FROM spaces
WHERE deleted_at IS NULL ORDER BY position, created_at, id`;
export interface SpaceChoice {
	id: string;
	title: string;
	open: number;
}

export interface DeletedSpaceRow {
	id: string;
	name: string;
	deleted_at: number;
	/** What is still in it, and comes back with it. */
	items: number;
}

/** The spaces that were deleted, the last one first. They can be restored. */
export const DELETED_SPACES_SQL = `
SELECT s.id, s.name, s.deleted_at,
	(SELECT COUNT(*) FROM all_items i WHERE i.space_id = s.id AND i.deleted_at IS NULL) AS items
FROM spaces s
WHERE s.deleted_at IS NOT NULL
ORDER BY s.deleted_at DESC, s.id`;

/**
 * Brings a deleted space back, with everything that was in it. It is not opened.
 * If another space has taken its name meanwhile, it comes back as "Name (restored)".
 * Returns the name it has now, or null when there is no such deleted space.
 */
export async function restoreSpace(db: Db, deviceId: string, id: string): Promise<string | null> {
	const gone = await db.query<{ name: string }>(
		`SELECT name FROM spaces WHERE id = ? AND deleted_at IS NOT NULL`,
		[id]
	);
	if (!gone.length) return null;
	const live = await db.query<Live>(LIVE_SQL);
	const taken = (name: string) => live.some((s) => sameName(s.name, name));
	let name = gone[0].name;
	for (let n = 1; taken(name); n++) {
		const mark = n === 1 ? ' (restored)' : ` (restored ${n})`;
		name = gone[0].name.slice(0, NAME_MAX - mark.length).trim() + mark;
	}
	const tx = new Tx(deviceId);
	const last = Math.max(0, ...live.map((s) => s.position));
	tx.update('spaces', { id }, { deleted_at: null, name, position: last + 1 }, null, id);
	await tx.commit(db);
	return name;
}

export type MoveResult =
	| 'ok'
	/** The item, or the space, is not there. */
	| 'gone'
	/** It is in that space already. */
	| 'same'
	/** A journal entry is the entry of its day in its space. It stays there. */
	| 'journal';

/**
 * Moves an item into another space, with everything under it: the steps of a to-do, the to-dos
 * written in a note, the to-dos of a project and their steps. Its tags, mentions, history and
 * tracked time go with it. It leaves what it was under: a step that is moved alone is a to-do
 * of its own in the other space, and a to-do leaves its project.
 */
export async function moveToSpace(
	db: Db,
	deviceId: string,
	itemId: string,
	spaceId: string
): Promise<MoveResult> {
	const found = await db.query<{ kind: string; parent_id: string | null; space_id: string }>(
		`SELECT kind, parent_id, space_id FROM all_items WHERE id = ? AND deleted_at IS NULL`,
		[itemId]
	);
	const item = found[0];
	const space = await db.query(`SELECT 1 AS ok FROM spaces WHERE id = ? AND deleted_at IS NULL`, [
		spaceId
	]);
	if (!item || !space.length) return 'gone';
	if (item.space_id === spaceId) return 'same';
	if (item.kind === 'journal') return 'journal';

	const under = await db.query<{ id: string }>(
		`WITH RECURSIVE under (id) AS (
			SELECT ?
			UNION SELECT c.id FROM all_items c JOIN under u ON c.parent_id = u.id
			UNION SELECT t.item_id FROM todos t JOIN under u ON t.project_id = u.id
		) SELECT id FROM under`,
		[itemId]
	);
	const tx = new Tx(deviceId);
	for (const { id } of under) tx.update('items', { id }, { space_id: spaceId }, id);
	if (item.parent_id) tx.update('items', { id: itemId }, { parent_id: null }, itemId);
	if (item.kind === 'todo') {
		const todo = await db.query<{ project_id: string | null }>(
			'SELECT project_id FROM todos WHERE item_id = ?',
			[itemId]
		);
		if (todo[0]?.project_id)
			tx.update('todos', { item_id: itemId }, { project_id: null, section_id: null }, itemId);
	}
	await tx.commit(db);
	return 'ok';
}
