// Projects: a named list of to-dos, in sections the person chooses.
// A project is an item of kind 'project'. Its name is the title and its goal is the body,
// so tags, mentions, links, search, history and export work on it like on any item.

import type { Db } from '#lib/db/driver.js';
import { Tx, type Row } from '#lib/db/tx.js';
import type { Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';
import { PEOPLE_COL, TAGS_COL, mentionPeople, tagItem } from './refs';
import type { TodoRow } from './tasks';

export type ProjectStatus = 'active' | 'someday';

export interface ProjectRow {
	id: string;
	title: string;
	/** The goal: what "done" looks like. */
	body: string;
	created_at: number;
	updated_at: number;
	due_day: Day | null;
	status: ProjectStatus;
	done_at: number | null;
	tags: string | null;
	people: string | null;
	/** Its to-dos, not counting their steps, and how many of them are done. */
	todos: number;
	todos_done: number;
	/** The estimates of its open to-dos, added up, in minutes. */
	left_min: number;
}

const IN_PROJECT = `FROM todos t JOIN items c ON c.id = t.item_id WHERE t.project_id = i.id AND c.kind = 'todo' AND c.deleted_at IS NULL`;

const SELECT = `
SELECT i.id, i.title, i.body, i.created_at, i.updated_at,
	p.due_day, p.status, p.done_at,
	${TAGS_COL} AS tags,
	${PEOPLE_COL} AS people,
	(SELECT COUNT(*) ${IN_PROJECT}) AS todos,
	(SELECT COUNT(*) ${IN_PROJECT} AND t.done_at IS NOT NULL) AS todos_done,
	(SELECT COALESCE(SUM(t.duration_min), 0) ${IN_PROJECT} AND t.done_at IS NULL) AS left_min
FROM items i JOIN projects p ON p.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'project'`;

export const PROJECT_TABLES = [
	'items',
	'projects',
	'project_sections',
	'todos',
	'item_tags',
	'tags',
	'item_people',
	'people'
] as const;

/** Every project: the ones still open first, in the order they were made. */
export const PROJECTS_SQL = `${SELECT} ORDER BY (p.done_at IS NOT NULL), i.created_at, i.n`;
export const PROJECT_SQL = `${SELECT} AND i.id = ?`;

/** The projects a to-do can be put in: active and not done. */
export const PROJECT_CHOICES_SQL = `
SELECT i.id, i.title FROM items i JOIN projects p ON p.item_id = i.id
WHERE i.deleted_at IS NULL AND i.kind = 'project' AND p.done_at IS NULL
ORDER BY (p.status = 'active') DESC, i.created_at, i.n`;

export interface SectionRow {
	id: string;
	project_id: string;
	name: string;
	position: number;
	todos: number;
	todos_done: number;
}

const IN_SECTION = `FROM todos t JOIN items c ON c.id = t.item_id WHERE t.section_id = s.id AND c.kind = 'todo' AND c.deleted_at IS NULL`;

/** The sections of every project, in order, with how many to-dos each holds. */
export const SECTIONS_SQL = `
SELECT s.id, s.project_id, s.name, s.position,
	(SELECT COUNT(*) ${IN_SECTION}) AS todos,
	(SELECT COUNT(*) ${IN_SECTION} AND t.done_at IS NOT NULL) AS todos_done
FROM project_sections s
WHERE s.deleted_at IS NULL
ORDER BY s.project_id, s.position, s.id`;
export const PROJECT_SECTIONS_SQL = SECTIONS_SQL.replace(
	'WHERE s.deleted_at IS NULL',
	'WHERE s.deleted_at IS NULL AND s.project_id = ?'
);

export const projectState = (p: ProjectRow): 'done' | ProjectStatus =>
	p.done_at !== null ? 'done' : p.status;

/** "Decide 3/3 · Book 0/4": one line for the sections of a project. */
export const sectionsLine = (sections: readonly SectionRow[]): string =>
	sections.map((s) => `${s.name} ${s.todos_done}/${s.todos}`).join(' · ');

/** The first open to-do of each project, in the project's own order. */
export function nextByProject(open: readonly TodoRow[]): Map<string, TodoRow> {
	const out = new Map<string, TodoRow>();
	for (const t of open) {
		if (t.project_id && !out.has(t.project_id)) out.set(t.project_id, t);
	}
	return out;
}

/** A name as it is typed after "+" in the bar: lower case, words joined by "-". */
export function projectSlug(title: string): string {
	return title
		.toLowerCase()
		.normalize('NFKD')
		.replace(/\p{M}+/gu, '')
		.replace(/[^\p{L}\p{N}]+/gu, '-')
		.replace(/^-+|-+$/g, '');
}

/**
 * The project that "+words" in the bar points at: the one whose name is exactly that,
 * else the one whose name starts with it, else the one that contains it.
 */
export function matchProject<T extends { title: string }>(
	word: string,
	projects: readonly T[]
): T | null {
	const w = projectSlug(word);
	if (!w) return null;
	const slugs = projects.map((p) => projectSlug(p.title));
	for (const test of [
		(s: string) => s === w,
		(s: string) => s.startsWith(w),
		(s: string) => s.includes(w)
	]) {
		const i = slugs.findIndex(test);
		if (i >= 0) return projects[i];
	}
	return null;
}

export interface NewProject {
	title: string;
	goal?: string;
	dueDay?: Day | null;
	status?: ProjectStatus;
	tags?: string[];
	people?: string[];
	/** The names of its sections, in order. */
	sections?: string[];
	at?: number;
}

export async function addProject(db: Db, deviceId: string, p: NewProject): Promise<string> {
	const at = p.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const id = newId(at);
	tx.insert(
		'items',
		{
			id,
			kind: 'project',
			title: p.title.trim(),
			body: p.goal?.trim() ?? '',
			created_at: at,
			updated_at: at
		},
		id
	);
	tx.insert(
		'projects',
		{ item_id: id, due_day: p.dueDay ?? null, status: p.status ?? 'active' },
		id
	);
	(p.sections ?? [])
		.map((s) => s.trim())
		.filter(Boolean)
		.forEach((name, i) => {
			tx.insert(
				'project_sections',
				{ id: newId(at + i), project_id: id, name, position: i + 1 },
				id
			);
		});
	await tagItem(db, tx, id, p.tags ?? []);
	await mentionPeople(db, tx, id, p.people ?? []);
	await tx.commit(db);
	return id;
}

export interface ProjectPatch {
	title?: string;
	body?: string;
	due_day?: Day | null;
	status?: ProjectStatus;
	done?: boolean;
	tags?: string[];
}

export async function updateProject(
	db: Db,
	deviceId: string,
	id: string,
	patch: ProjectPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const item: Row = {};
	if (patch.title !== undefined) item.title = patch.title;
	if (patch.body !== undefined) item.body = patch.body;
	tx.update('items', { id }, item, id);
	const row: Row = {};
	if (patch.due_day !== undefined) row.due_day = patch.due_day;
	if (patch.status !== undefined) row.status = patch.status;
	if (patch.done !== undefined) row.done_at = patch.done ? tx.at : null;
	tx.update('projects', { item_id: id }, row, id);
	if (patch.tags) {
		tx.raw(
			'UPDATE item_tags SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
			[tx.at, id],
			['item_tags']
		);
		await tagItem(db, tx, id, patch.tags);
	}
	await tx.commit(db);
}

/** Deletes a project and the to-dos in it, with their steps. */
export async function deleteProject(db: Db, deviceId: string, id: string): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('items', { id }, { deleted_at: tx.at }, id);
	const inside = await db.query<{ id: string }>(
		`WITH RECURSIVE down (id) AS (
			SELECT t.item_id FROM todos t JOIN items i ON i.id = t.item_id
			WHERE t.project_id = ? AND i.deleted_at IS NULL
			UNION ALL
			SELECT c.id FROM items c JOIN down ON c.parent_id = down.id
			WHERE c.kind = 'todo' AND c.deleted_at IS NULL
		) SELECT id FROM down`,
		[id]
	);
	for (const t of inside) tx.update('items', { id: t.id }, { deleted_at: tx.at }, t.id);
	await tx.commit(db);
}

async function nextSectionPosition(db: Db, projectId: string): Promise<number> {
	const rows = await db.query<{ p: number | null }>(
		'SELECT MAX(position) AS p FROM project_sections WHERE project_id = ? AND deleted_at IS NULL',
		[projectId]
	);
	return (rows[0]?.p ?? 0) + 1;
}

export async function addSection(
	db: Db,
	deviceId: string,
	projectId: string,
	name: string
): Promise<string | null> {
	const n = name.trim();
	if (!n) return null;
	const tx = new Tx(deviceId);
	const id = newId(tx.at);
	tx.insert(
		'project_sections',
		{ id, project_id: projectId, name: n, position: await nextSectionPosition(db, projectId) },
		projectId
	);
	await tx.commit(db);
	return id;
}

export async function renameSection(
	db: Db,
	deviceId: string,
	projectId: string,
	sectionId: string,
	name: string
): Promise<void> {
	const n = name.trim();
	if (!n) return;
	const tx = new Tx(deviceId);
	tx.update('project_sections', { id: sectionId }, { name: n }, projectId);
	await tx.commit(db);
}

/** Takes a section away. Its to-dos stay in the project, without a section. */
export async function removeSection(
	db: Db,
	deviceId: string,
	projectId: string,
	sectionId: string
): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('project_sections', { id: sectionId }, { deleted_at: tx.at }, projectId);
	const inside = await db.query<{ item_id: string }>(
		'SELECT item_id FROM todos WHERE section_id = ?',
		[sectionId]
	);
	for (const t of inside) {
		tx.update('todos', { item_id: t.item_id }, { section_id: null }, t.item_id);
	}
	await tx.commit(db);
}

/** Moves a section one place earlier (-1) or later (1) in its project. */
export async function moveSection(
	db: Db,
	deviceId: string,
	projectId: string,
	sectionId: string,
	by: -1 | 1
): Promise<void> {
	const all = await db.query<{ id: string }>(
		'SELECT id FROM project_sections WHERE project_id = ? AND deleted_at IS NULL ORDER BY position, id',
		[projectId]
	);
	const from = all.findIndex((s) => s.id === sectionId);
	const to = from + by;
	if (from < 0 || to < 0 || to >= all.length) return;
	[all[from], all[to]] = [all[to], all[from]];
	const tx = new Tx(deviceId);
	// The order is not something to see in a history, so it is logged without an item.
	all.forEach((s, i) => {
		tx.update('project_sections', { id: s.id }, { position: i + 1 }, null, s.id);
	});
	await tx.commit(db);
}

/**
 * Turns a to-do with steps into a project, in place: the ID, the tags, the mentions,
 * the links and the history are kept. Its steps become the project's to-dos.
 * Only a to-do that is not itself a step can become a project.
 */
export async function todoToProject(db: Db, deviceId: string, todoId: string): Promise<boolean> {
	const rows = await db.query<{
		id: string;
		parent_id: string | null;
		parent_kind: string | null;
		due_day: Day | null;
	}>(
		`SELECT i.id, i.parent_id, (SELECT p.kind FROM items p WHERE p.id = i.parent_id) AS parent_kind, t.due_day
		FROM items i JOIN todos t ON t.item_id = i.id
		WHERE i.id = ? AND i.kind = 'todo' AND i.deleted_at IS NULL AND t.repeat IS NULL`,
		[todoId]
	);
	const todo = rows[0];
	if (!todo || todo.parent_kind === 'todo') return false;
	const steps = await db.query<{ id: string }>(
		`SELECT c.id FROM items c JOIN todos t ON t.item_id = c.id
		WHERE c.parent_id = ? AND c.kind = 'todo' AND c.deleted_at IS NULL
		ORDER BY t.position, c.created_at, c.n`,
		[todoId]
	);
	const tx = new Tx(deviceId);
	const item: Row = { kind: 'project' };
	if (todo.parent_id) {
		// It was written inside a note. A project stands alone, so the note becomes a link.
		item.parent_id = null;
		tx.insert(
			'links',
			{ id: newId(tx.at), from_id: todoId, to_id: todo.parent_id, created_at: tx.at },
			todoId
		);
	}
	tx.update('items', { id: todoId }, item, todoId);
	tx.insert('projects', { item_id: todoId, due_day: todo.due_day, status: 'active' }, todoId);
	// The old to-do row is no longer a to-do of any project.
	tx.update('todos', { item_id: todoId }, { project_id: null, section_id: null }, null, todoId);
	steps.forEach((s, i) => {
		tx.update('items', { id: s.id }, { parent_id: null }, s.id);
		tx.update('todos', { item_id: s.id }, { project_id: todoId, position: i + 1 }, s.id);
	});
	await tx.commit(db);
	return true;
}
