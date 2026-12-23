// Export: every item as a Markdown file, grouped by area, in one zip.
// It walks the same table of "to Markdown" functions that each kind registers.
// The export is of every space, so it reads `all_items`, one space at a time.

import { areaById, kindOf, type ItemKind } from '#lib/design/kinds.js';
import type { Db } from '#lib/db/driver.js';
import { amountText } from '#lib/grocery/ingredients.js';
import { SECTIONS } from '#lib/grocery/sections.js';
import { clockTime, durationText, toDay } from '#lib/utils/dates.js';
import { priceText } from './buy';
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
	parent_id: string | null;
	parent_kind: string | null;
	done_at: number | null;
	due_day: string | null;
	due_time: string | null;
	todo_min: number | null;
	repeat: string | null;
	position: number | null;
	project_id: string | null;
	project: string | null;
	section: string | null;
	section_pos: number | null;
	event_day: string | null;
	event_time: string | null;
	event_min: number | null;
	journal_day: string | null;
	url: string | null;
	media_kind: string | null;
	status: string | null;
	buy_url: string | null;
	price_cents: number | null;
	currency: string | null;
	shop: string | null;
	g_amount: number | null;
	g_unit: string | null;
	g_section: string | null;
	g_got_at: number | null;
	project_due: string | null;
	project_status: string | null;
	project_done: number | null;
	tracked_ms: number;
	pinned_at: number | null;
	/** For a tracker: its logs as "start end amount", joined by commas. */
	tracker_logs: string | null;
	tracker_unit: string | null;
}

export const EXPORT_SQL = `
SELECT i.id, i.kind, i.title, i.body, i.created_at, i.updated_at, i.pinned_at,
	${TAGS_COL} AS tags, ${PEOPLE_COL} AS people,
	i.parent_id, (SELECT p.kind FROM all_items p WHERE p.id = i.parent_id) AS parent_kind,
	t.done_at, t.due_day, t.due_time, t.duration_min AS todo_min, t.repeat, t.position, t.project_id,
	(SELECT x.title FROM all_items x WHERE x.id = t.project_id AND x.deleted_at IS NULL) AS project,
	(SELECT s.name FROM project_sections s WHERE s.id = t.section_id AND s.deleted_at IS NULL) AS section,
	(SELECT s.position FROM project_sections s WHERE s.id = t.section_id AND s.deleted_at IS NULL) AS section_pos,
	e.day AS event_day, e.time AS event_time, e.duration_min AS event_min,
	j.day AS journal_day,
	m.url, m.media_kind, m.status,
	b.url AS buy_url, b.price_cents, b.currency, b.shop,
	g.amount AS g_amount, g.unit AS g_unit, g.section AS g_section, g.got_at AS g_got_at,
	pr.due_day AS project_due, pr.status AS project_status, pr.done_at AS project_done,
	(SELECT COALESCE(SUM(ts.ended_at - ts.started_at), 0) FROM time_sessions ts
		WHERE ts.item_id = i.id AND ts.deleted_at IS NULL AND ts.ended_at IS NOT NULL AND ts.kind <> 'break') AS tracked_ms,
	(SELECT group_concat(tl.started_at || ' ' || COALESCE(tl.ended_at, '') || ' ' || COALESCE(tl.amount, ''), ',' ORDER BY tl.started_at)
		FROM tracker_logs tl WHERE tl.item_id = i.id AND tl.deleted_at IS NULL) AS tracker_logs,
	tk.unit AS tracker_unit
FROM all_items i
LEFT JOIN todos t ON t.item_id = i.id
LEFT JOIN events e ON e.item_id = i.id
LEFT JOIN journals j ON j.item_id = i.id
LEFT JOIN media m ON m.item_id = i.id
LEFT JOIN buys b ON b.item_id = i.id
LEFT JOIN grocery_items g ON g.item_id = i.id
LEFT JOIN projects pr ON pr.item_id = i.id
LEFT JOIN trackers tk ON tk.item_id = i.id
WHERE i.deleted_at IS NULL AND i.space_id = ?
ORDER BY i.created_at, i.n`;

/** The photos of the journal of one space, the oldest day first. */
const PHOTOS_SQL = `
SELECT j.day, p.mime, p.bytes
FROM journal_photos p
JOIN journals j ON j.item_id = p.item_id
JOIN all_items i ON i.id = p.item_id
WHERE i.deleted_at IS NULL AND i.space_id = ?
ORDER BY j.day, p.created_at, p.id`;

export interface ExportFile {
	path: string;
	/** The text of a Markdown file. Empty for a file that is not text. */
	text: string;
	/** For a file that is not text, such as a photo of the journal. */
	bytes?: Uint8Array;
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
	const isProject = r.kind === 'project';
	const isBuy = r.kind === 'buy';
	const trackedMin = Math.floor(r.tracked_ms / 60_000);
	return {
		id: r.id,
		kind: r.kind,
		title: r.title,
		body: r.body,
		tags: splitWords(r.tags),
		people: splitWords(r.people),
		created_at: r.created_at,
		updated_at: r.updated_at,
		done_at: isProject ? r.project_done : r.done_at,
		due_day: isProject ? r.project_due : r.due_day,
		due_time: r.due_time,
		duration_min: r.kind === 'event' ? r.event_min : r.todo_min,
		repeat: r.repeat,
		day: r.kind === 'journal' ? r.journal_day : r.event_day,
		time: r.event_time,
		url: isBuy ? r.buy_url : r.url,
		media_kind: r.media_kind,
		status: isProject ? r.project_status : r.status,
		price: isBuy ? priceText(r.price_cents, r.currency ?? 'USD') || null : null,
		shop: isBuy ? r.shop : null,
		project: r.project,
		section: r.section,
		tracked: trackedMin > 0 ? durationText(trackedMin) : null,
		pinned: r.pinned_at !== null
	};
}

/** The folder of a kind that does not go in the folder of its area. */
const FOLDERS: Partial<Record<ItemKind, string>> = {
	project: 'projects',
	checklist: 'checklists',
	buy: 'to-buy'
};

const byPosition = (a: ExportRow, b: ExportRow) =>
	(a.position ?? 0) - (b.position ?? 0) || a.created_at - b.created_at;
const box = (r: ExportRow) => `- [${r.done_at ? 'x' : ' '}] ${r.title}`;

/** The logs of a tracker, one line for each: "- 2026-11-28 12:50 to 14:25". */
function logLines(r: ExportRow): string {
	if (!r.tracker_logs) return '';
	const stamp = (ms: number) => `${toDay(new Date(ms))} ${clockTime(ms)}`;
	return r.tracker_logs
		.split(',')
		.map((log) => {
			const [start, end, amount] = log.split(' ');
			const from = Number(start);
			const to = end ? Number(end) : null;
			const sameDay = to !== null && toDay(new Date(to)) === toDay(new Date(from));
			const span =
				to === null ? ', running' : to !== from ? ` to ${sameDay ? clockTime(to) : stamp(to)}` : '';
			const much = amount ? `, ${amount}${r.tracker_unit ? ' ' + r.tracker_unit : ''}` : '';
			return `- ${stamp(from)}${span}${much}`;
		})
		.join('\n');
}

/**
 * One Markdown file for each item, in a folder for its area.
 * A step has no file: it is a task line in the file of the to-do above it.
 * A project lists its to-dos under a heading for each section.
 * The grocery list is one file.
 */
export function exportFiles(rows: readonly ExportRow[]): ExportFile[] {
	const isStep = (r: ExportRow) => r.kind === 'todo' && r.parent_kind === 'todo';
	const kids = new Map<string, ExportRow[]>();
	for (const r of rows) {
		if (!isStep(r) || !r.parent_id) continue;
		kids.set(r.parent_id, [...(kids.get(r.parent_id) ?? []), r]);
	}
	const stepLines = (id: string, depth: number): string[] =>
		(kids.get(id) ?? [])
			.sort(byPosition)
			.flatMap((k) => ['  '.repeat(depth) + box(k), ...stepLines(k.id, depth + 1)]);

	const projectLines = (id: string): string => {
		const todos = rows
			.filter((r) => r.project_id === id && r.kind === 'todo' && !isStep(r))
			.sort((a, b) => (a.section_pos ?? -1) - (b.section_pos ?? -1) || byPosition(a, b));
		const out: string[] = [];
		let section: string | null | undefined;
		for (const t of todos) {
			if (t.section !== section) {
				section = t.section;
				if (section) out.push('', `## ${section}`, '');
			}
			out.push(box(t), ...stepLines(t.id, 1));
		}
		return out.join('\n').trim();
	};

	const used = new Set<string>();
	const files: ExportFile[] = [];
	for (const r of rows) {
		if (isStep(r) || r.kind === 'grocery') continue;
		const item = toExportItem(r);
		if (r.kind === 'project') item.lines = projectLines(r.id);
		else if (r.kind === 'todo' || r.kind === 'buy') item.lines = stepLines(r.id, 1).join('\n');
		else if (r.kind === 'tracker') item.lines = logLines(r);
		const folder = FOLDERS[r.kind] ?? areaById(kindOf(r.kind).area).label.toLowerCase();
		const base =
			r.kind === 'journal'
				? (r.journal_day ?? toDay(new Date(r.created_at)))
				: slug(r.title || r.body.split('\n')[0]);
		let path = `${folder}/${base}.md`;
		// Two items with the same name: add the end of the ID to the second one.
		if (used.has(path)) path = `${folder}/${base}-${r.id.slice(-6)}.md`;
		used.add(path);
		files.push({ path, text: toMarkdown(item) });
	}

	const grocery = rows.filter((r) => r.kind === 'grocery');
	if (grocery.length) {
		const lines = ['# Grocery list'];
		for (const section of SECTIONS) {
			const things = grocery.filter((g) => (g.g_section ?? 'Other') === section);
			if (!things.length) continue;
			lines.push('', `## ${section}`, '');
			for (const g of things) {
				const amount = amountText(g.g_amount, g.g_unit ?? '');
				lines.push(`- [${g.g_got_at ? 'x' : ' '}] ${g.title}${amount ? `, ${amount}` : ''}`);
			}
		}
		files.push({ path: 'grocery/list.md', text: lines.join('\n') + '\n' });
	}
	return files;
}

/**
 * The files of every space. With one space they are as they always were. With more, each
 * space is a folder named after it, with the folders of the areas inside.
 */
export async function buildExport(db: Db): Promise<ExportFile[]> {
	const spaces = await db.query<{ id: string; name: string }>(
		'SELECT id, name FROM spaces WHERE deleted_at IS NULL ORDER BY position, created_at, id'
	);
	const out: ExportFile[] = [];
	const used = new Set<string>();
	for (const s of spaces) {
		const files = exportFiles(await db.query<ExportRow>(EXPORT_SQL, [s.id]));
		// The photos of the journal go beside its entries, and each entry links to its own.
		const photos = await db.query<{ day: string; mime: string; bytes: Uint8Array }>(PHOTOS_SQL, [
			s.id
		]);
		const counts = new Map<string, number>();
		for (const p of photos) {
			const n = (counts.get(p.day) ?? 0) + 1;
			counts.set(p.day, n);
			const name = `${p.day}-${n}.${p.mime === 'image/png' ? 'png' : 'jpg'}`;
			files.push({ path: `journal/photos/${name}`, text: '', bytes: p.bytes });
			const entry = files.find((f) => f.path === `journal/${p.day}.md`);
			if (entry) entry.text = `${entry.text.trimEnd()}\n\n![Photo ${n}](photos/${name})\n`;
		}
		if (spaces.length === 1) return files;
		let folder = slug(s.name);
		// Two spaces whose names make the same folder: add the end of the ID to the second one.
		if (used.has(folder)) folder = `${folder}-${s.id.slice(-6)}`;
		used.add(folder);
		for (const f of files) out.push({ ...f, path: `${folder}/${f.path}` });
	}
	return out;
}

/** Packs the files into a zip. The zip library is loaded only when an export is made. */
export async function zipFiles(files: readonly ExportFile[]): Promise<Uint8Array> {
	const { strToU8, zipSync } = await import('fflate');
	const entries: Record<string, Uint8Array> = {};
	for (const f of files) entries[f.path] = f.bytes ?? strToU8(f.text);
	return zipSync(entries, { level: 6 });
}
