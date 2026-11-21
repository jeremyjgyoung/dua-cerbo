// Export: every item as a Markdown file, grouped by area, in one zip.
// It walks the same table of "to Markdown" functions that each kind registers.

import { areaById, kindOf, type ItemKind } from '#lib/design/kinds.js';
import type { Db } from '#lib/db/driver.js';
import { toDay } from '#lib/utils/dates.js';
import { toMarkdown, type ExportItem } from './markdown';
import { PEOPLE_COL, TAGS_COL, splitWords } from './refs';

interface ExportRow {
	id: string;
	kind: ItemKind;
	title: string;
	body: string;
	created_at: number;
	updated_at: number;
	tags: string | null;
	people: string | null;
	done_at: number | null;
	due_day: string | null;
	due_time: string | null;
	todo_min: number | null;
	repeat: string | null;
	event_day: string | null;
	event_time: string | null;
	event_min: number | null;
	journal_day: string | null;
	url: string | null;
	media_kind: string | null;
	status: string | null;
}

export const EXPORT_SQL = `
SELECT i.id, i.kind, i.title, i.body, i.created_at, i.updated_at,
	${TAGS_COL} AS tags, ${PEOPLE_COL} AS people,
	t.done_at, t.due_day, t.due_time, t.duration_min AS todo_min, t.repeat,
	e.day AS event_day, e.time AS event_time, e.duration_min AS event_min,
	j.day AS journal_day,
	m.url, m.media_kind, m.status
FROM items i
LEFT JOIN todos t ON t.item_id = i.id
LEFT JOIN events e ON e.item_id = i.id
LEFT JOIN journals j ON j.item_id = i.id
LEFT JOIN media m ON m.item_id = i.id
WHERE i.deleted_at IS NULL
ORDER BY i.created_at, i.n`;

export interface ExportFile {
	path: string;
	text: string;
}

/** A file name made from a title: lower case, words joined by "-". */
export function slug(text: string): string {
	const s = text
		.toLowerCase()
		.normalize('NFKD')
		.replace(/\p{M}+/gu, '')
		.replace(/[^\p{L}\p{N}]+/gu, '-')
		.replace(/^-+|-+$/g, '')
		.slice(0, 60)
		.replace(/-+$/, '');
	return s || 'untitled';
}

function toExportItem(r: ExportRow): ExportItem {
	return {
		id: r.id,
		kind: r.kind,
		title: r.title,
		body: r.body,
		tags: splitWords(r.tags),
		people: splitWords(r.people),
		created_at: r.created_at,
		updated_at: r.updated_at,
		done_at: r.done_at,
		due_day: r.due_day,
		due_time: r.due_time,
		duration_min: r.kind === 'event' ? r.event_min : r.todo_min,
		repeat: r.repeat,
		day: r.kind === 'journal' ? r.journal_day : r.event_day,
		time: r.event_time,
		url: r.url,
		media_kind: r.media_kind,
		status: r.status
	};
}

/** One Markdown file for each item, in a folder for its area. */
export function exportFiles(rows: readonly ExportRow[]): ExportFile[] {
	const used = new Set<string>();
	return rows.map((r) => {
		const item = toExportItem(r);
		const folder = areaById(kindOf(r.kind).area).label.toLowerCase();
		const base =
			r.kind === 'journal'
				? (r.journal_day ?? toDay(new Date(r.created_at)))
				: slug(r.title || r.body.split('\n')[0]);
		let path = `${folder}/${base}.md`;
		// Two items with the same name: add the end of the ID to the second one.
		if (used.has(path)) path = `${folder}/${base}-${r.id.slice(-6)}.md`;
		used.add(path);
		return { path, text: toMarkdown(item) };
	});
}

export async function buildExport(db: Db): Promise<ExportFile[]> {
	return exportFiles(await db.query<ExportRow>(EXPORT_SQL));
}

/** Packs the files into a zip. The zip library is loaded only when an export is made. */
export async function zipFiles(files: readonly ExportFile[]): Promise<Uint8Array> {
	const { strToU8, zipSync } = await import('fflate');
	const entries: Record<string, Uint8Array> = {};
	for (const f of files) entries[f.path] = strToU8(f.text);
	return zipSync(entries, { level: 6 });
}
