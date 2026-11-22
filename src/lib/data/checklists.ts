// Checklists: lists that are used again and again, such as a packing list or a surf list.
// A checklist is an item of kind 'checklist' with things in groups.
// Using it makes an ordinary to-do whose steps are copies of the things. The use can then change
// (a thing added, a thing left out) without changing the checklist, until the person says so.

import type { Db } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import type { Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';
import { matchProject, projectSlug } from './projects';
import { TAGS_COL, tagItem } from './refs';
import { closeIfComplete, reopenFrom } from './tasks';

export interface ChecklistRow {
	id: string;
	title: string;
	/** The things as Markdown. It is written by this module so search and export see them. */
	body: string;
	created_at: number;
	updated_at: number;
	tags: string | null;
	/** Not null for a pinned checklist: when it was pinned. */
	pinned_at: number | null;
	things: number;
	groups: number;
	/** How many times it was used, and when the last use was made. */
	uses: number;
	last_use_at: number | null;
	last_use_day: Day | null;
}

const LIVE_USES = `FROM checklist_uses u JOIN items ui ON ui.id = u.todo_id WHERE u.checklist_id = i.id AND ui.deleted_at IS NULL`;

const SELECT = `
SELECT i.id, i.title, i.body, i.created_at, i.updated_at, i.pinned_at,
	${TAGS_COL} AS tags,
	(SELECT COUNT(*) FROM checklist_things th WHERE th.checklist_id = i.id AND th.deleted_at IS NULL) AS things,
	(SELECT COUNT(*) FROM checklist_groups g WHERE g.checklist_id = i.id AND g.deleted_at IS NULL) AS groups,
	(SELECT COUNT(*) ${LIVE_USES}) AS uses,
	(SELECT MAX(u.created_at) ${LIVE_USES}) AS last_use_at,
	(SELECT MAX(ut.due_day) FROM checklist_uses u JOIN items ui ON ui.id = u.todo_id JOIN todos ut ON ut.item_id = u.todo_id
		WHERE u.checklist_id = i.id AND ui.deleted_at IS NULL) AS last_use_day
FROM items i
WHERE i.deleted_at IS NULL AND i.kind = 'checklist'`;

export const CHECKLIST_TABLES = [
	'items',
	'todos',
	'checklist_groups',
	'checklist_things',
	'checklist_uses',
	'checklist_steps',
	'item_tags',
	'tags'
] as const;

/**
 * The day of the use that counts as the last one: the latest day a use has, or the day the
 * newest use was made, whichever is later. A use with no day counts by when it was made.
 * `dayOf` turns a moment into a day.
 */
export function lastUseDay(
	l: Pick<ChecklistRow, 'last_use_at' | 'last_use_day'>,
	dayOf: (ms: number) => Day
): Day | null {
	const made = l.last_use_at ? dayOf(l.last_use_at) : null;
	if (!l.last_use_day) return made;
	return made && made > l.last_use_day ? made : l.last_use_day;
}

/** Every checklist: the pinned ones first, in the order they were pinned, then the most used. */
export const CHECKLISTS_SQL = `${SELECT} ORDER BY (i.pinned_at IS NULL), i.pinned_at, uses DESC, i.created_at, i.n`;

/**
 * True when a checklist matches what was typed in the search box of the Checklists screen.
 * Every word must be in its name or in the names and notes of its things. A word that starts
 * with "#" must be one of its tags (or the start of one, while it is being typed).
 */
export function matchesChecklist(
	l: Pick<ChecklistRow, 'title' | 'body' | 'tags'>,
	query: string
): boolean {
	const text = `${l.title}\n${l.body}`.toLowerCase();
	const tags = (l.tags ?? '').split(' ').filter(Boolean);
	return query
		.toLowerCase()
		.split(/\s+/)
		.filter(Boolean)
		.every((word) =>
			word.startsWith('#')
				? word.length === 1 || tags.some((t) => t.startsWith(word.slice(1)))
				: text.includes(word)
		);
}

export type ChecklistAsk<T> =
	/** Make a new checklist with this name. */
	| { do: 'make'; name: string }
	/** Use a checklist. `runName` names the to-do. `timed` is false when the day words are part of the name. */
	| { do: 'use'; list: T; runName: string | null; timed: boolean }
	/** "name: ..." was typed, and no checklist has that name. */
	| { do: 'none'; asked: string };

/**
 * What the words after "/checklist" in the bar ask for.
 *   new friday shutdown        makes a checklist, whatever lists there are
 *   packing: Bali trip fri     uses Packing, as a to-do named "Bali trip"
 *   surf fri                   uses the checklist the words point at (Surf day)
 *   packing for bali           the words begin with a checklist's whole name: uses it, under those words
 *   anything else              makes a checklist with that name
 * `title` is the text without tags and day words, and `plain` is the text with the day words in.
 */
export function readChecklistAsk<T extends { title: string }>(
	a: { title: string; plain: string; make: boolean },
	lists: readonly T[]
): ChecklistAsk<T> | null {
	const plain = a.plain.trim();
	if (a.make) return plain ? { do: 'make', name: plain } : null;
	if (!plain) return null;
	const colon = a.title.indexOf(':');
	if (colon > 0) {
		const asked = a.title.slice(0, colon).trim();
		const list = matchProject(asked, lists);
		const runName = a.title.slice(colon + 1).trim() || null;
		return list ? { do: 'use', list, runName, timed: true } : { do: 'none', asked };
	}
	// The whole text, day words and all, is the name of a checklist: "friday shutdown".
	const whole = matchProject(plain, lists);
	if (whole) return { do: 'use', list: whole, runName: null, timed: plain === a.title.trim() };
	const byTitle = a.title ? matchProject(a.title, lists) : null;
	if (byTitle) return { do: 'use', list: byTitle, runName: null, timed: true };
	// "packing for bali": the longest checklist name the words begin with.
	const typed = projectSlug(a.title);
	const begins = lists
		.filter((l) => typed.startsWith(projectSlug(l.title) + '-'))
		.sort((x, y) => y.title.length - x.title.length)[0];
	if (begins) return { do: 'use', list: begins, runName: a.title, timed: true };
	return { do: 'make', name: plain };
}
export const CHECKLIST_SQL = `${SELECT} AND i.id = ?`;

export interface GroupRow {
	id: string;
	name: string;
	position: number;
}

export const GROUPS_SQL = `
SELECT g.id, g.name, g.position FROM checklist_groups g
WHERE g.checklist_id = ? AND g.deleted_at IS NULL
ORDER BY g.position, g.id`;

export interface ThingRow {
	id: string;
	group_id: string | null;
	name: string;
	note: string;
	position: number;
	kept_at: number | null;
	/** In how many uses it was offered, and in how many of those it was left out. */
	offered: number;
	left_out: number;
}

const IN_USES = `FROM checklist_steps s JOIN items si ON si.id = s.todo_id JOIN items ui ON ui.id = s.use_id
	WHERE s.thing_id = th.id AND ui.deleted_at IS NULL`;

/** The things of one checklist. Things without a group come first, then group by group. */
export const THINGS_SQL = `
SELECT th.id, g.id AS group_id, th.name, th.note, th.position, th.kept_at,
	(SELECT COUNT(*) ${IN_USES}) AS offered,
	(SELECT COUNT(*) ${IN_USES} AND si.deleted_at IS NOT NULL) AS left_out
FROM checklist_things th
LEFT JOIN checklist_groups g ON g.id = th.group_id AND g.deleted_at IS NULL
WHERE th.checklist_id = ? AND th.deleted_at IS NULL
ORDER BY (g.id IS NOT NULL), g.position, g.id, th.position, th.id`;

export interface Group<T> {
	id: string | null;
	name: string;
	things: T[];
}

/** The things put under their groups, in order. A group with no things is kept, so it can be filled. */
export function inGroups(
	groups: readonly GroupRow[],
	things: readonly ThingRow[]
): Group<ThingRow>[] {
	const out: Group<ThingRow>[] = [];
	const loose = things.filter((t) => t.group_id === null);
	if (loose.length || groups.length === 0) out.push({ id: null, name: '', things: loose });
	for (const g of groups) {
		out.push({ id: g.id, name: g.name, things: things.filter((t) => t.group_id === g.id) });
	}
	return out;
}

/** The things as Markdown: a heading for each group and a line for each thing. */
export function checklistBody(groups: readonly Group<{ name: string; note: string }>[]): string {
	return groups
		.filter((g) => g.things.length > 0)
		.map((g) => {
			const lines = g.things.map((t) => `- ${t.name}${t.note ? ` (${t.note})` : ''}`);
			return (g.name ? `## ${g.name}\n\n` : '') + lines.join('\n');
		})
		.join('\n\n');
}

/**
 * A thing that is left out more often than not, in at least three uses, and that the person
 * has not said to keep. The screen asks about the first one.
 */
export function oftenLeftOut(things: readonly ThingRow[]): ThingRow | null {
	return (
		things.find((t) => t.kept_at === null && t.offered >= 3 && t.left_out * 2 > t.offered) ?? null
	);
}

/** Writes the things into the checklist's text. Call after every change to its groups or things. */
async function refreshBody(db: Db, deviceId: string, checklistId: string): Promise<void> {
	const groups = await db.query<GroupRow>(GROUPS_SQL, [checklistId]);
	const things = await db.query<ThingRow>(THINGS_SQL, [checklistId]);
	const body = checklistBody(inGroups(groups, things));
	const now = await db.query<{ body: string }>('SELECT body FROM items WHERE id = ?', [
		checklistId
	]);
	if (!now.length || now[0].body === body) return;
	const tx = new Tx(deviceId);
	tx.update('items', { id: checklistId }, { body }, checklistId);
	await tx.commit(db);
}

export interface NewChecklist {
	title: string;
	tags?: string[];
	/** A group with an empty name holds the things that are in no group. */
	groups?: { name: string; things: (string | { name: string; note?: string })[] }[];
	at?: number;
}

export async function addChecklist(db: Db, deviceId: string, c: NewChecklist): Promise<string> {
	const at = c.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const id = newId(at);
	const shaped = (c.groups ?? []).map((g) => ({
		id: null,
		name: g.name.trim(),
		things: g.things.map((t) =>
			typeof t === 'string'
				? { name: t.trim(), note: '' }
				: { name: t.name.trim(), note: t.note ?? '' }
		)
	}));
	tx.insert(
		'items',
		{
			id,
			kind: 'checklist',
			title: c.title.trim(),
			body: checklistBody(shaped),
			created_at: at,
			updated_at: at
		},
		id
	);
	let n = 0;
	shaped.forEach((g, gi) => {
		const groupId = g.name ? newId(at + n++) : null;
		if (groupId) {
			tx.insert(
				'checklist_groups',
				{ id: groupId, checklist_id: id, name: g.name, position: gi + 1 },
				id
			);
		}
		g.things.forEach((t, ti) => {
			if (!t.name) return;
			tx.insert(
				'checklist_things',
				{
					id: newId(at + n++),
					checklist_id: id,
					group_id: groupId,
					name: t.name,
					note: t.note,
					position: ti + 1,
					created_at: at
				},
				id
			);
		});
	});
	await tagItem(db, tx, id, c.tags ?? []);
	await tx.commit(db);
	return id;
}

const maxPosition = async (db: Db, sql: string, params: (string | null)[]): Promise<number> =>
	((await db.query<{ p: number | null }>(sql, params))[0]?.p ?? 0) + 1;

export async function addGroup(
	db: Db,
	deviceId: string,
	checklistId: string,
	name: string
): Promise<string | null> {
	const n = name.trim();
	if (!n) return null;
	const tx = new Tx(deviceId);
	const id = newId(tx.at);
	const position = await maxPosition(
		db,
		'SELECT MAX(position) AS p FROM checklist_groups WHERE checklist_id = ? AND deleted_at IS NULL',
		[checklistId]
	);
	tx.insert('checklist_groups', { id, checklist_id: checklistId, name: n, position }, checklistId);
	await tx.commit(db);
	return id;
}

export async function renameGroup(
	db: Db,
	deviceId: string,
	checklistId: string,
	groupId: string,
	name: string
): Promise<void> {
	const n = name.trim();
	if (!n) return;
	const tx = new Tx(deviceId);
	tx.update('checklist_groups', { id: groupId }, { name: n }, checklistId);
	await tx.commit(db);
	await refreshBody(db, deviceId, checklistId);
}

/** Takes a group away. Its things stay on the checklist, in no group. */
export async function removeGroup(
	db: Db,
	deviceId: string,
	checklistId: string,
	groupId: string
): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('checklist_groups', { id: groupId }, { deleted_at: tx.at }, checklistId);
	const inside = await db.query<{ id: string }>(
		'SELECT id FROM checklist_things WHERE group_id = ? AND deleted_at IS NULL',
		[groupId]
	);
	for (const t of inside) {
		tx.update('checklist_things', { id: t.id }, { group_id: null }, checklistId);
	}
	await tx.commit(db);
	await refreshBody(db, deviceId, checklistId);
}

async function insertThing(
	db: Db,
	tx: Tx,
	checklistId: string,
	groupId: string | null,
	name: string,
	note: string
): Promise<string> {
	const id = newId(tx.at);
	const position = await maxPosition(
		db,
		'SELECT MAX(position) AS p FROM checklist_things WHERE checklist_id = ? AND group_id IS ? AND deleted_at IS NULL',
		[checklistId, groupId]
	);
	tx.insert(
		'checklist_things',
		{ id, checklist_id: checklistId, group_id: groupId, name, note, position, created_at: tx.at },
		checklistId
	);
	return id;
}

export async function addThing(
	db: Db,
	deviceId: string,
	checklistId: string,
	groupId: string | null,
	name: string,
	note = ''
): Promise<string | null> {
	const n = name.trim();
	if (!n) return null;
	const tx = new Tx(deviceId);
	const id = await insertThing(db, tx, checklistId, groupId, n, note.trim());
	await tx.commit(db);
	await refreshBody(db, deviceId, checklistId);
	return id;
}

export interface ThingPatch {
	name?: string;
	note?: string;
	/** Moves the thing into another group, as its last thing. null: into no group. */
	group_id?: string | null;
	/** True: the person wants to keep a thing they often leave out. The screen stops asking. */
	kept?: boolean;
	/** True takes the thing off the checklist. */
	removed?: boolean;
}

export async function updateThing(
	db: Db,
	deviceId: string,
	checklistId: string,
	thingId: string,
	patch: ThingPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const moved =
		patch.group_id === undefined
			? {}
			: {
					group_id: patch.group_id,
					position: await maxPosition(
						db,
						'SELECT MAX(position) AS p FROM checklist_things WHERE checklist_id = ? AND group_id IS ? AND deleted_at IS NULL',
						[checklistId, patch.group_id]
					)
				};
	tx.update(
		'checklist_things',
		{ id: thingId },
		{
			...moved,
			name: patch.name?.trim() || undefined,
			note: patch.note?.trim(),
			kept_at: patch.kept === undefined ? undefined : patch.kept ? tx.at : null,
			deleted_at: patch.removed === undefined ? undefined : patch.removed ? tx.at : null
		},
		checklistId
	);
	await tx.commit(db);
	await refreshBody(db, deviceId, checklistId);
}

/** Moves a thing one place earlier (-1) or later (1) among the things of its group. */
export async function moveThing(
	db: Db,
	deviceId: string,
	checklistId: string,
	thingId: string,
	by: -1 | 1
): Promise<void> {
	const all = await db.query<ThingRow>(THINGS_SQL, [checklistId]);
	const me = all.find((t) => t.id === thingId);
	if (!me) return;
	const beside = all.filter((t) => t.group_id === me.group_id);
	const from = beside.findIndex((t) => t.id === thingId);
	const to = from + by;
	if (to < 0 || to >= beside.length) return;
	[beside[from], beside[to]] = [beside[to], beside[from]];
	const tx = new Tx(deviceId);
	beside.forEach((t, i) => {
		tx.update('checklist_things', { id: t.id }, { position: i + 1 }, null, t.id);
	});
	await tx.commit(db);
	await refreshBody(db, deviceId, checklistId);
}

/** Moves a group one place earlier (-1) or later (1) among the groups of its checklist. */
export async function moveGroup(
	db: Db,
	deviceId: string,
	checklistId: string,
	groupId: string,
	by: -1 | 1
): Promise<void> {
	const all = await db.query<GroupRow>(GROUPS_SQL, [checklistId]);
	const from = all.findIndex((g) => g.id === groupId);
	const to = from + by;
	if (from < 0 || to < 0 || to >= all.length) return;
	[all[from], all[to]] = [all[to], all[from]];
	const tx = new Tx(deviceId);
	all.forEach((g, i) => {
		tx.update('checklist_groups', { id: g.id }, { position: i + 1 }, null, g.id);
	});
	await tx.commit(db);
	await refreshBody(db, deviceId, checklistId);
}

/** A new checklist with the same groups and things, to change into something else. */
export async function copyChecklist(
	db: Db,
	deviceId: string,
	checklistId: string,
	title: string
): Promise<string> {
	const groups = await db.query<GroupRow>(GROUPS_SQL, [checklistId]);
	const things = await db.query<ThingRow>(THINGS_SQL, [checklistId]);
	const tags = await db.query<{ name: string }>(
		`SELECT g.name FROM item_tags it JOIN tags g ON g.id = it.tag_id WHERE it.item_id = ? AND it.deleted_at IS NULL`,
		[checklistId]
	);
	return addChecklist(db, deviceId, {
		title,
		tags: tags.map((t) => t.name),
		groups: inGroups(groups, things).map((g) => ({
			name: g.name,
			things: g.things.map((t) => ({ name: t.name, note: t.note }))
		}))
	});
}

// ---- using a checklist ----

export interface UseOptions {
	/** undefined: no day. */
	day?: Day | null;
	time?: string | null;
	/** The name of the to-do. Without one it is the name of the checklist. */
	title?: string;
	projectId?: string | null;
	sectionId?: string | null;
	/** Things (by ID) that are not needed this time. They are there as "left out this time". */
	skip?: string[];
	at?: number;
}

/**
 * Makes a to-do from a checklist, with one step for each thing, in one write.
 * Returns the ID of the to-do, or null when there is no such checklist, or no thing to do
 * (the checklist is empty, or every thing was skipped).
 */
export async function useChecklist(
	db: Db,
	deviceId: string,
	checklistId: string,
	opt: UseOptions = {}
): Promise<string | null> {
	const list = (await db.query<ChecklistRow>(CHECKLIST_SQL, [checklistId]))[0];
	if (!list) return null;
	const groups = await db.query<GroupRow>(GROUPS_SQL, [checklistId]);
	const things = await db.query<ThingRow>(THINGS_SQL, [checklistId]);
	const skip = new Set(opt.skip ?? []);
	if (!things.some((t) => !skip.has(t.id))) return null;
	const at = opt.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const id = newId(at);
	tx.insert(
		'items',
		{ id, kind: 'todo', title: opt.title?.trim() || list.title, created_at: at, updated_at: at },
		id
	);
	let position = 0;
	if (opt.projectId) {
		position = await maxPosition(db, 'SELECT MAX(position) AS p FROM todos WHERE project_id = ?', [
			opt.projectId
		]);
	}
	tx.insert(
		'todos',
		{
			item_id: id,
			due_day: opt.day ?? null,
			due_time: opt.time ?? null,
			project_id: opt.projectId ?? undefined,
			section_id: opt.sectionId ?? undefined,
			position
		},
		id
	);
	tx.insert('checklist_uses', { todo_id: id, checklist_id: checklistId, created_at: at }, id);
	let n = 1;
	for (const g of inGroups(groups, things)) {
		for (const t of g.things) {
			const stepId = newId(at + n);
			tx.insert(
				'items',
				{
					id: stepId,
					kind: 'todo',
					title: t.name,
					parent_id: id,
					created_at: at,
					updated_at: at,
					// A thing that is not needed this time is there, left out: it can be put back,
					// and it counts when the checklist asks if the thing is still wanted.
					deleted_at: skip.has(t.id) ? at : undefined
				},
				stepId
			);
			tx.insert('todos', { item_id: stepId, position: n }, stepId);
			tx.insert(
				'checklist_steps',
				{ todo_id: stepId, use_id: id, thing_id: t.id, group_name: g.name },
				stepId
			);
			n++;
		}
	}
	await tagItem(db, tx, id, (list.tags ?? '').split(' ').filter(Boolean));
	await tx.commit(db);
	return id;
}

export interface RunStep {
	id: string;
	title: string;
	done_at: number | null;
	/** Not null when the step was left out this time. */
	deleted_at: number | null;
	position: number;
	/** Null for a thing that was added for this use only. */
	thing_id: string | null;
	group_name: string;
	decision: 'list' | 'once' | null;
	decided_thing_id: string | null;
}

/**
 * Every step of one use, the left-out ones too, in the order of the checklist.
 * The steps are the to-dos under the use. A step that was added on Tasks has no row in
 * `checklist_steps`: it reads as a thing added for this time, in no group.
 */
export const RUN_SQL = `
SELECT i.id, i.title, t.done_at, i.deleted_at, t.position,
	s.thing_id, COALESCE(s.group_name, '') AS group_name, s.decision, s.decided_thing_id
FROM items i
JOIN todos t ON t.item_id = i.id
LEFT JOIN checklist_steps s ON s.todo_id = i.id
WHERE i.parent_id = ? AND i.kind = 'todo'
ORDER BY t.position, i.created_at, i.n`;

export const RUN_TABLES = ['items', 'todos', 'checklist_steps', 'checklist_uses'] as const;

/** The steps of a use under the group names they had when the checklist was used. */
export function runGroups(steps: readonly RunStep[]): Group<RunStep>[] {
	const out: Group<RunStep>[] = [];
	for (const s of steps) {
		let g = out.find((x) => x.name === s.group_name);
		if (!g) {
			g = { id: null, name: s.group_name, things: [] };
			out.push(g);
		}
		g.things.push(s);
	}
	return out;
}

export interface RunChange {
	step: RunStep;
	/** 'added': a thing that is not on the checklist. 'left': a thing of the checklist that was left out. */
	kind: 'added' | 'left';
}

/** What this use changed against the checklist. A thing added and then left out is no change. */
export function runChanges(steps: readonly RunStep[]): RunChange[] {
	const out: RunChange[] = [];
	for (const s of steps) {
		if (s.thing_id === null && s.deleted_at === null) out.push({ step: s, kind: 'added' });
		else if (s.thing_id !== null && s.deleted_at !== null) out.push({ step: s, kind: 'left' });
	}
	return out;
}

interface UseOf {
	use_id: string;
	checklist_id: string;
	/** 0 when the checklist was deleted. The use lives on, and no longer changes the checklist. */
	live: number;
}

/** The use a step belongs to: the to-do above it, when that to-do was made from a checklist. */
const useOf = async (db: Db, stepId: string) =>
	(
		await db.query<UseOf>(
			`SELECT i.parent_id AS use_id, u.checklist_id, (cl.deleted_at IS NULL) AS live
			FROM items i
			JOIN checklist_uses u ON u.todo_id = i.parent_id
			JOIN items cl ON cl.id = u.checklist_id
			WHERE i.id = ? AND i.kind = 'todo'`,
			[stepId]
		)
	)[0];

const stepOf = async (db: Db, useId: string, stepId: string) =>
	(await db.query<RunStep>(RUN_SQL, [useId])).find((s) => s.id === stepId);

/**
 * Takes back what the choice "the checklist changes too" did for a step: the thing it put on
 * the checklist comes off, or the thing it took off comes back.
 */
function takeBack(tx: Tx, step: RunStep, checklistId: string): void {
	if (step.decision !== 'list') return;
	if (step.decided_thing_id) {
		tx.update(
			'checklist_things',
			{ id: step.decided_thing_id },
			{ deleted_at: tx.at },
			checklistId
		);
	} else if (step.thing_id) {
		tx.update('checklist_things', { id: step.thing_id }, { deleted_at: null }, checklistId);
	}
}

/**
 * A step that is left out or put back is no longer the change a choice was made about
 * (see `runChanges`), so the choice goes, and with it what it did to the checklist.
 * Without this the checklist stayed changed with no way to undo it.
 */
function dropChoice(tx: Tx, step: RunStep | undefined, use: UseOf): boolean {
	if (!step?.decision) return false;
	takeBack(tx, step, use.checklist_id);
	tx.update(
		'checklist_steps',
		{ todo_id: step.id },
		{ decision: null, decided_thing_id: null },
		step.id
	);
	return step.decision === 'list';
}

/** Leaves a thing out of this use. If it was the last open one, the to-do is done. */
export async function leaveOut(db: Db, deviceId: string, stepId: string): Promise<void> {
	const use = await useOf(db, stepId);
	if (!use) return;
	const step = await stepOf(db, use.use_id, stepId);
	const tx = new Tx(deviceId);
	tx.update('items', { id: stepId }, { deleted_at: tx.at }, stepId);
	// Only a thing that was added this time loses its choice here: for a thing of the
	// checklist, being left out is the change the choice is about.
	const changed = step?.thing_id === null && dropChoice(tx, step, use);
	await tx.commit(db);
	if (changed) await refreshBody(db, deviceId, use.checklist_id);
	await closeIfComplete(db, deviceId, use.use_id);
}

/** Puts a left-out thing back. An open thing opens the to-do again. */
export async function putBack(db: Db, deviceId: string, stepId: string): Promise<void> {
	const use = await useOf(db, stepId);
	if (!use) return;
	const step = await stepOf(db, use.use_id, stepId);
	const tx = new Tx(deviceId);
	tx.update('items', { id: stepId }, { deleted_at: null }, stepId);
	const changed = step?.thing_id !== null && dropChoice(tx, step, use);
	if (step?.done_at === null) await reopenFrom(db, tx, use.use_id);
	await tx.commit(db);
	if (changed) await refreshBody(db, deviceId, use.checklist_id);
}

/** Adds a thing to this use only. It goes last in the group it is given. */
export async function addForThisTime(
	db: Db,
	deviceId: string,
	useId: string,
	name: string,
	groupName = '',
	at: number = Date.now()
): Promise<string | null> {
	const n = name.trim();
	if (!n) return null;
	const steps = await db.query<RunStep>(RUN_SQL, [useId]);
	const inGroup = steps.filter((s) => s.group_name === groupName);
	const after = inGroup.length
		? inGroup[inGroup.length - 1].position
		: (steps.at(-1)?.position ?? 0);
	const next = steps.find((s) => s.position > after)?.position ?? after + 1;
	const tx = new Tx(deviceId, at);
	const id = newId(at);
	tx.insert(
		'items',
		{ id, kind: 'todo', title: n, parent_id: useId, created_at: at, updated_at: at },
		id
	);
	tx.insert('todos', { item_id: id, position: (after + next) / 2 }, id);
	tx.insert('checklist_steps', { todo_id: id, use_id: useId, group_name: groupName }, id);
	await reopenFrom(db, tx, useId);
	await tx.commit(db);
	return id;
}

/**
 * Says what a change of this use means for the checklist.
 * 'list': the checklist changes too (an added thing goes on it, a left-out thing comes off it).
 * 'once': only this time. null takes the choice back.
 */
export async function decide(
	db: Db,
	deviceId: string,
	stepId: string,
	choice: 'list' | 'once' | null
): Promise<void> {
	const use = await useOf(db, stepId);
	// A checklist that was deleted is not changed any more.
	if (!use || !use.live) return;
	const step = await stepOf(db, use.use_id, stepId);
	if (!step) return;
	const tx = new Tx(deviceId);
	let decidedThing: string | null = null;

	// First take back what an earlier "list" choice did.
	takeBack(tx, step, use.checklist_id);
	if (choice === 'list') {
		if (step.thing_id === null) {
			const group = await db.query<{ id: string }>(
				'SELECT id FROM checklist_groups WHERE checklist_id = ? AND name = ? AND deleted_at IS NULL',
				[use.checklist_id, step.group_name]
			);
			decidedThing = await insertThing(
				db,
				tx,
				use.checklist_id,
				group[0]?.id ?? null,
				step.title,
				''
			);
		} else {
			tx.update('checklist_things', { id: step.thing_id }, { deleted_at: tx.at }, use.checklist_id);
		}
	}
	// A step that was added on Tasks has no row yet.
	tx.upsert(
		'checklist_steps',
		{ todo_id: stepId },
		{
			use_id: use.use_id,
			group_name: step.group_name,
			decision: choice,
			decided_thing_id: decidedThing
		},
		stepId
	);
	await tx.commit(db);
	await refreshBody(db, deviceId, use.checklist_id);
}

/**
 * Keeps the steps of a to-do as a new checklist. A step that has steps of its own becomes a group.
 * Returns the ID of the checklist, or null when the to-do has no steps.
 */
export async function saveAsChecklist(
	db: Db,
	deviceId: string,
	todoId: string
): Promise<string | null> {
	const rows = await db.query<{ id: string; parent_id: string; title: string }>(
		`WITH RECURSIVE down (id, level) AS (
			SELECT id, 0 FROM items WHERE id = ?
			UNION ALL
			SELECT c.id, down.level + 1 FROM items c JOIN down ON c.parent_id = down.id
			WHERE c.kind = 'todo' AND c.deleted_at IS NULL AND down.level < 2
		)
		SELECT i.id, i.parent_id, i.title FROM down JOIN items i ON i.id = down.id JOIN todos t ON t.item_id = i.id
		WHERE down.level > 0 ORDER BY down.level, t.position, i.created_at, i.n`,
		[todoId]
	);
	const top = rows.filter((r) => r.parent_id === todoId);
	if (top.length === 0) return null;
	const todo = await db.query<{ title: string; tags: string | null }>(
		`SELECT i.title, ${TAGS_COL} AS tags FROM items i WHERE i.id = ?`,
		[todoId]
	);
	const kidsOf = (id: string) => rows.filter((r) => r.parent_id === id).map((r) => r.title);
	const plain = top.filter((t) => kidsOf(t.id).length === 0).map((t) => t.title);
	const groups = top
		.filter((t) => kidsOf(t.id).length > 0)
		.map((t) => ({ name: t.title, things: kidsOf(t.id) }));
	return addChecklist(db, deviceId, {
		title: todo[0]?.title ?? 'Checklist',
		tags: (todo[0]?.tags ?? '').split(' ').filter(Boolean),
		groups: [...(plain.length ? [{ name: '', things: plain }] : []), ...groups]
	});
}
