// Notes. A note is an item with a title and a Markdown text. It can hold to-dos
// (real to-dos, which also show in Tasks) and it can link to any other item.

import { PEOPLE_COL, TAGS_COL } from './refs';

export interface NoteListRow {
	id: string;
	title: string;
	preview: string;
	updated_at: number;
	tags: string | null;
	links: number;
}

export const NOTES_SQL = `
SELECT i.id, i.title, substr(i.body, 1, 160) AS preview, i.updated_at, ${TAGS_COL} AS tags,
	(SELECT COUNT(*) FROM links l WHERE l.deleted_at IS NULL AND (l.from_id = i.id OR l.to_id = i.id)) AS links
FROM items i
WHERE i.deleted_at IS NULL AND i.kind = 'note'
ORDER BY i.updated_at DESC`;

export interface NoteRow {
	id: string;
	title: string;
	body: string;
	created_at: number;
	updated_at: number;
	tags: string | null;
	people: string | null;
}

export const NOTE_SQL = `
SELECT i.id, i.title, i.body, i.created_at, i.updated_at, ${TAGS_COL} AS tags, ${PEOPLE_COL} AS people
FROM items i
WHERE i.deleted_at IS NULL AND i.kind = 'note' AND i.id = ?`;

export const NOTE_TABLES = [
	'items',
	'item_tags',
	'tags',
	'item_people',
	'people',
	'links'
] as const;

/** The first lines of a note's text as plain words, for a list. */
export function previewText(markdown: string): string {
	return markdown
		.replace(/^#+\s*/gm, '')
		.replace(/^\s*[-*]\s(\[.\]\s)?/gm, '')
		.replace(/[*_`>]/g, '')
		.replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
		.replace(/\s+/g, ' ')
		.trim();
}
