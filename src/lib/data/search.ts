// Search for the bar: items by their words, tags by name, people by name.

import type { ItemKind } from '#lib/design/kinds.js';

export interface Hit {
	id: string;
	kind: ItemKind;
	title: string;
	body: string;
	day: string | null;
}

/**
 * Turns typed text into a full-text query: every word must be present,
 * and the last word may be only the start of a word. Returns null if there is nothing to look for.
 */
export function ftsQuery(text: string): string | null {
	const words = text.toLowerCase().match(/[\p{L}\p{N}]+/gu);
	if (!words) return null;
	return words.map((w) => `"${w}"*`).join(' ');
}

/** The day is the day of a journal entry or of an event, so a hit can open on it. */
export const SEARCH_SQL = `
SELECT i.id, i.kind, i.title, substr(i.body, 1, 140) AS body, COALESCE(j.day, e.day) AS day
FROM items_fts f
JOIN items i ON i.n = f.rowid
LEFT JOIN journals j ON j.item_id = i.id
LEFT JOIN events e ON e.item_id = i.id
WHERE items_fts MATCH ? AND i.deleted_at IS NULL
ORDER BY rank
LIMIT ?`;

export const SEARCH_COUNT_SQL = `
SELECT COUNT(*) AS n FROM items_fts f JOIN items i ON i.n = f.rowid
WHERE items_fts MATCH ? AND i.deleted_at IS NULL`;

export interface TagHit {
	name: string;
	n: number;
}

/**
 * Tags whose name contains the text, most used first. The parameter is a LIKE pattern.
 * A tag that is on nothing here (it was deleted, its items were, or they are in another space)
 * is not found. The count is written out after HAVING: the name `n` there would be the column
 * of that name in `items`, not the count.
 */
export const TAGS_FIND_SQL = `
SELECT g.name, COUNT(i.id) AS n
FROM tags g
LEFT JOIN item_tags it ON it.tag_id = g.id AND it.deleted_at IS NULL
LEFT JOIN items i ON i.id = it.item_id AND i.deleted_at IS NULL
WHERE g.name LIKE ? ESCAPE '\\'
GROUP BY g.id
HAVING COUNT(i.id) > 0
ORDER BY n DESC, g.name
LIMIT ?`;

/** How many tags are on at least one item. */
export const TAG_TOTAL_SQL = `
SELECT COUNT(*) AS n FROM tags g WHERE EXISTS (
	SELECT 1 FROM item_tags it JOIN items i ON i.id = it.item_id
	WHERE it.tag_id = g.id AND it.deleted_at IS NULL AND i.deleted_at IS NULL
)`;

export interface PersonHit {
	handle: string;
	name: string;
	n: number;
}

export const PEOPLE_FIND_SQL = `
SELECT p.handle, p.name, COUNT(i.id) AS n
FROM people p
LEFT JOIN item_people ip ON ip.person_id = p.id AND ip.deleted_at IS NULL
LEFT JOIN items i ON i.id = ip.item_id AND i.deleted_at IS NULL
WHERE p.deleted_at IS NULL AND (p.handle LIKE ? ESCAPE '\\' OR p.name LIKE ? ESCAPE '\\')
GROUP BY p.id
ORDER BY n DESC, p.handle
LIMIT ?`;

/** A LIKE pattern for "contains this text", with the special characters made plain. */
export function likeContains(text: string): string {
	return `%${text.replace(/[\\%_]/g, (c) => '\\' + c)}%`;
}

/** What to show for a hit: its title, or the start of its text if it has no title. */
export function hitLabel(hit: Hit): string {
	const text = hit.title || hit.body.split('\n')[0];
	return text.length > 60 ? text.slice(0, 57) + '…' : text;
}
