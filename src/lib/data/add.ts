// Adds one item of any kind. The bar, the "new" screens and the sample data all use this.

import type { ItemKind } from '#lib/design/kinds.js';
import type { Db } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import { toDay, type Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';
import { mentionPeople, tagItem } from './refs';

export interface NewItem {
	kind: ItemKind;
	title: string;
	body?: string;
	tags?: string[];
	people?: string[];
	/** undefined: today. null: no day ("someday"). */
	day?: Day | null;
	time?: string | null;
	durationMin?: number | null;
	/** 'daily', 'weekdays' or 'weekly:1,3,5'. A to-do with a repeat is a habit. */
	repeat?: string | null;
	url?: string | null;
	mediaKind?: 'link' | 'article' | 'video' | 'podcast' | 'book' | 'image' | 'file';
	lengthText?: string | null;
	status?: 'todo' | 'going' | 'done';
	/** The item this one was written inside, for a to-do in a note. */
	parentId?: string | null;
	/** For a to-do: the project it goes into, and the section there. Without a day it waits in the project. */
	projectId?: string | null;
	sectionId?: string | null;
	/** When it was made. Defaults to now; the sample data sets the past. */
	at?: number;
}

const URL_RE = /\bhttps?:\/\/\S+/i;

/** The place after the last to-do of a project. */
async function nextInProject(db: Db, projectId: string): Promise<number> {
	const rows = await db.query<{ p: number | null }>(
		'SELECT MAX(position) AS p FROM todos WHERE project_id = ?',
		[projectId]
	);
	return (rows[0]?.p ?? 0) + 1;
}

export async function addItem(db: Db, deviceId: string, item: NewItem): Promise<string> {
	const at = item.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const today = toDay(new Date(at));
	// A to-do put in a project has no day unless one is given: it waits in the project.
	const day = item.day === undefined ? (item.projectId ? null : today) : item.day;
	let id = newId(at);

	if (item.kind === 'journal') {
		// The journal has one entry for each day. A new line goes into that day's entry.
		const entryDay = day ?? today;
		const existing = await db.query<{ id: string; body: string }>(
			`SELECT i.id, i.body FROM journals j JOIN items i ON i.id = j.item_id WHERE j.day = ? AND i.deleted_at IS NULL`,
			[entryDay]
		);
		const line = [item.title, item.body].filter(Boolean).join('\n\n');
		if (existing.length) {
			id = existing[0].id;
			const body = existing[0].body ? `${existing[0].body}\n\n${line}` : line;
			tx.update('items', { id }, { body }, id);
		} else {
			tx.insert(
				'items',
				{ id, kind: 'journal', title: '', body: line, created_at: at, updated_at: at },
				id
			);
			tx.insert('journals', { item_id: id, day: entryDay }, id);
		}
	} else {
		let title = item.title.trim();
		let url = item.url ?? null;
		if (item.kind === 'saved' && !url) {
			const m = URL_RE.exec(title);
			if (m) {
				url = m[0];
				title = title.replace(m[0], '').trim() || url;
			}
		}
		tx.insert(
			'items',
			{
				id,
				kind: item.kind,
				title,
				body: item.body ?? '',
				parent_id: item.parentId ?? undefined,
				created_at: at,
				updated_at: at
			},
			id
		);
		if (item.kind === 'todo') {
			tx.insert(
				'todos',
				{
					item_id: id,
					due_day: item.repeat ? (day ?? today) : day,
					due_time: item.time ?? null,
					duration_min: item.durationMin ?? null,
					repeat: item.repeat ?? null,
					project_id: item.projectId ?? undefined,
					section_id: item.sectionId ?? undefined,
					position: item.projectId ? await nextInProject(db, item.projectId) : undefined
				},
				id
			);
		} else if (item.kind === 'event') {
			tx.insert(
				'events',
				{
					item_id: id,
					day: day ?? today,
					time: item.time ?? null,
					duration_min: item.durationMin ?? null
				},
				id
			);
		} else if (item.kind === 'saved') {
			tx.insert(
				'media',
				{
					item_id: id,
					url,
					media_kind: item.mediaKind ?? 'link',
					length_text: item.lengthText ?? null,
					status: item.status ?? 'todo'
				},
				id
			);
		}
	}

	await tagItem(db, tx, id, item.tags ?? []);
	await mentionPeople(db, tx, id, item.people ?? []);
	await tx.commit(db);
	return id;
}
