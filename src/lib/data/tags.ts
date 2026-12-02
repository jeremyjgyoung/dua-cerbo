// Tags: one tag joins items from every area.
// A tag is seen in a space when an item of that space has it, and a change to a tag
// (a new name, joining, deleting) changes only the items of the space that is open.

import type { Db } from '#lib/db/driver.js';
import { OPEN_SPACE, Tx } from '#lib/db/tx.js';
import { newId } from '#lib/utils/ids.js';

export interface TagRow {
	name: string;
	total: number;
	todo: number;
	note: number;
	journal: number;
	saved: number;
	event: number;
	project: number;
	checklist: number;
	buy: number;
}

/** Every tag that is on at least one item, with how many it has in each area, most used first. */
export const TAGS_ALL_SQL = `
SELECT g.name,
	COUNT(i.id) AS total,
	COALESCE(SUM(i.kind = 'todo'), 0) AS todo,
	COALESCE(SUM(i.kind = 'note'), 0) AS note,
	COALESCE(SUM(i.kind = 'journal'), 0) AS journal,
	COALESCE(SUM(i.kind = 'saved'), 0) AS saved,
	COALESCE(SUM(i.kind = 'event'), 0) AS event,
	COALESCE(SUM(i.kind = 'project'), 0) AS project,
	COALESCE(SUM(i.kind = 'checklist'), 0) AS checklist,
	COALESCE(SUM(i.kind = 'buy'), 0) AS buy
FROM tags g
LEFT JOIN item_tags it ON it.tag_id = g.id AND it.deleted_at IS NULL
LEFT JOIN items i ON i.id = it.item_id AND i.deleted_at IS NULL
GROUP BY g.id
HAVING total > 0
ORDER BY total DESC, g.name`;

/** The tags most often on the same items as one tag. */
export const TAGS_WITH_SQL = `
SELECT g2.name, COUNT(*) AS n
FROM tags g
JOIN item_tags a ON a.tag_id = g.id AND a.deleted_at IS NULL
JOIN items i ON i.id = a.item_id AND i.deleted_at IS NULL
JOIN item_tags b ON b.item_id = a.item_id AND b.deleted_at IS NULL AND b.tag_id <> g.id
JOIN tags g2 ON g2.id = b.tag_id
WHERE g.name = ?
GROUP BY g2.id
ORDER BY n DESC, g2.name
LIMIT 6`;

export const TAG_TABLES = ['tags', 'item_tags', 'items'] as const;

/**
 * Deletes a tag: it comes off every item of this space. The items stay. Returns how many items had it.
 * Typing the tag again later brings it back as a new, empty tag.
 */
export async function deleteTag(db: Db, deviceId: string, name: string): Promise<number> {
	const links = await db.query<{ item_id: string; tag_id: string }>(
		`SELECT it.item_id, it.tag_id FROM item_tags it JOIN tags g ON g.id = it.tag_id
		JOIN items i ON i.id = it.item_id
		WHERE g.name = ? AND it.deleted_at IS NULL`,
		[cleanTagName(name)]
	);
	if (links.length === 0) return 0;
	const tx = new Tx(deviceId);
	for (const l of links) {
		tx.update(
			'item_tags',
			{ item_id: l.item_id, tag_id: l.tag_id },
			{ deleted_at: tx.at },
			l.item_id
		);
	}
	await tx.commit(db);
	return links.length;
}

/** A tag name as it is stored: lower case, no "#", no spaces. */
export function cleanTagName(text: string): string {
	return text
		.trim()
		.replace(/^#/, '')
		.toLowerCase()
		.replace(/\s+/g, '-')
		.replace(/[^\p{L}\p{N}_-]/gu, '');
}

/**
 * Gives a tag a new name. If a tag with the new name exists, the two become one:
 * every item of the old tag gets the other tag.
 * A tag that another space uses too keeps its name there: here its items get the new one.
 * Returns the name the tag has afterwards, or null if nothing changed.
 */
export async function renameTag(
	db: Db,
	deviceId: string,
	oldName: string,
	newName: string
): Promise<string | null> {
	const name = cleanTagName(newName);
	if (!name || name === oldName.toLowerCase()) return null;
	const found = await db.query<{ id: string; name: string }>(
		'SELECT id, name FROM tags WHERE name IN (?, ?)',
		[oldName, name]
	);
	const from = found.find((t) => t.name.toLowerCase() === oldName.toLowerCase());
	const into = found.find((t) => t.name.toLowerCase() === name);
	if (!from) return null;

	const elsewhere = await db.query(
		`SELECT 1 AS ok FROM item_tags it JOIN all_items i ON i.id = it.item_id
		WHERE it.tag_id = ? AND it.deleted_at IS NULL AND i.deleted_at IS NULL
			AND i.space_id <> ${OPEN_SPACE} LIMIT 1`,
		[from.id]
	);

	const tx = new Tx(deviceId);
	if (!into && elsewhere.length === 0) {
		tx.update('tags', { id: from.id }, { name }, null, from.id);
	} else {
		let intoId = into?.id;
		if (!intoId) {
			intoId = newId();
			tx.insert('tags', { id: intoId, name, created_at: tx.at }, null);
		}
		const links = await db.query<{ item_id: string }>(
			`SELECT it.item_id FROM item_tags it JOIN items i ON i.id = it.item_id
			WHERE it.tag_id = ? AND it.deleted_at IS NULL`,
			[from.id]
		);
		for (const l of links) {
			tx.upsert(
				'item_tags',
				{ item_id: l.item_id, tag_id: intoId },
				{ deleted_at: null },
				l.item_id
			);
			tx.update(
				'item_tags',
				{ item_id: l.item_id, tag_id: from.id },
				{ deleted_at: tx.at },
				l.item_id
			);
		}
	}
	await tx.commit(db);
	return name;
}
