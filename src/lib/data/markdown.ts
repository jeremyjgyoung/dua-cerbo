// Every kind of item can become Markdown. One function for each kind, in one table:
// TypeScript reports an error here if a kind is added without one.
// A later "Export all" step only has to walk this table.

import type { ItemKind } from '#lib/design/kinds.js';
import { durationText, toDay } from '#lib/utils/dates.js';

export interface ExportItem {
	id: string;
	kind: ItemKind;
	title: string;
	body: string;
	tags: string[];
	people: string[];
	created_at: number;
	updated_at: number;
	// Fields that only some kinds have.
	done_at?: number | null;
	due_day?: string | null;
	due_time?: string | null;
	duration_min?: number | null;
	repeat?: string | null;
	day?: string | null;
	time?: string | null;
	url?: string | null;
	media_kind?: string | null;
	status?: string | null;
	price?: string | null;
	shop?: string | null;
	/** For a to-do in a project: the project's name and the section it is in. */
	project?: string | null;
	section?: string | null;
	/** Time tracked on it, as text such as "50m". */
	tracked?: string | null;
	/** True for a pinned item (a checklist that is kept on top). */
	pinned?: boolean;
	/**
	 * Lines that go under the first line: the steps of a to-do as indented task lines,
	 * or the to-dos of a project under a heading for each section.
	 */
	lines?: string;
}

type Fields = [string, string | null | undefined][];

function header(item: ExportItem, extra: Fields): string {
	const fields: Fields = [
		['id', item.id],
		['kind', item.kind],
		...extra,
		['tags', item.tags.length ? `[${item.tags.join(', ')}]` : null],
		['people', item.people.length ? `[${item.people.join(', ')}]` : null],
		['created', toDay(new Date(item.created_at))],
		['updated', toDay(new Date(item.updated_at))]
	];
	const lines = fields
		.filter(([, v]) => v !== null && v !== undefined && v !== '')
		.map(([k, v]) => `${k}: ${v}`);
	return `---\n${lines.join('\n')}\n---\n`;
}

const withBody = (head: string, first: string, body: string) =>
	[head, first, body.trim()].filter((part) => part !== '').join('\n') + '\n';

export const TO_MARKDOWN: Record<ItemKind, (item: ExportItem) => string> = {
	todo: (item) =>
		withBody(
			header(item, [
				['due', [item.due_day, item.due_time].filter(Boolean).join(' ') || null],
				['estimate', item.duration_min ? durationText(item.duration_min) : null],
				['repeat', item.repeat],
				['project', item.project],
				['section', item.section],
				['tracked', item.tracked],
				['done', item.done_at ? toDay(new Date(item.done_at)) : null]
			]),
			`- [${item.done_at ? 'x' : ' '}] ${item.title}\n${item.lines ? item.lines + '\n' : ''}`,
			item.body
		),
	event: (item) =>
		withBody(
			header(item, [
				['when', [item.day, item.time].filter(Boolean).join(' ') || null],
				['length', item.duration_min ? durationText(item.duration_min) : null]
			]),
			`# ${item.title}\n`,
			item.body
		),
	journal: (item) =>
		withBody(header(item, [['day', item.day]]), `# ${item.day ?? item.title}\n`, item.body),
	note: (item) => withBody(header(item, []), `# ${item.title}\n`, item.body),
	saved: (item) =>
		withBody(
			header(item, [
				['url', item.url],
				['type', item.media_kind],
				['status', item.status]
			]),
			`# ${item.title}\n`,
			item.body
		),
	capture: (item) => withBody(header(item, []), item.title, item.body),
	project: (item) =>
		withBody(
			header(item, [
				['due', item.due_day],
				['status', item.status],
				['done', item.done_at ? toDay(new Date(item.done_at)) : null]
			]),
			`# ${item.title}\n`,
			[item.body.trim(), item.lines ?? ''].filter(Boolean).join('\n\n')
		),
	checklist: (item) =>
		withBody(
			header(item, [['pinned', item.pinned ? 'yes' : null]]),
			`# ${item.title}\n`,
			item.body
		),
	buy: (item) =>
		withBody(
			header(item, [
				['url', item.url],
				['price', item.price],
				['shop', item.shop],
				['buy by', item.due_day],
				['bought', item.done_at ? toDay(new Date(item.done_at)) : null]
			]),
			`- [${item.done_at ? 'x' : ' '}] ${item.title}\n`,
			item.body
		),
	grocery: (item) => withBody(header(item, []), `- [ ] ${item.title}\n`, item.body),
	// A tracker's file is its name and one line for each time it was logged.
	tracker: (item) => withBody(header(item, []), `# ${item.title}\n`, item.lines ?? '')
};

export const toMarkdown = (item: ExportItem): string => TO_MARKDOWN[item.kind](item);
