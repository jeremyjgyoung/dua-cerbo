// Changes that every kind of item shares: its title, its text, its tags, and links to other items.

import type { ItemKind } from '#lib/design/kinds.js';
import type { Db } from '#lib/db/driver.js';
import { Tx, type Row } from '#lib/db/tx.js';
import { newId } from '#lib/utils/ids.js';
import { tagItem } from './refs';

export interface ItemPatch {
	title?: string;
	body?: string;
	tags?: string[];
	/** True pins the item, false takes the pin off. Pinned checklists are on top of their list. */
	pinned?: boolean;
}

export async function updateItem(
	db: Db,
	deviceId: string,
	id: string,
	patch: ItemPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const row: Row = {};
	if (patch.title !== undefined) row.title = patch.title;
	if (patch.body !== undefined) row.body = patch.body;
	if (patch.pinned !== undefined) row.pinned_at = patch.pinned ? tx.at : null;
	tx.update('items', { id }, row, id);
	if (patch.tags) {
		// Take away every tag link, then put back the ones that stay.
		tx.raw(
			'UPDATE item_tags SET deleted_at = ? WHERE item_id = ? AND deleted_at IS NULL',
			[tx.at, id],
			['item_tags']
		);
		await tagItem(db, tx, id, patch.tags);
	}
	if (tx.stmts.length === 0) return;
	await tx.commit(db);
}

/** Reads "#a #b, c" into ['a', 'b', 'c']. */
export function parseTags(text: string): string[] {
	const seen = new Set<string>();
	for (const raw of text.split(/[\s,]+/)) {
		const t = raw.replace(/^#/, '').toLowerCase();
		if (t) seen.add(t);
	}
	return [...seen];
}

// ---- links between items ----

export interface LinkedRow {
	link_id: string;
	id: string;
	kind: ItemKind;
	title: string;
	body: string;
	day: string | null;
}

const LINK_COLS = `l.id AS link_id, i.id, i.kind, i.title, substr(i.body, 1, 120) AS body, j.day`;

/** The items that one item links to. */
export const LINKS_FROM_SQL = `
SELECT ${LINK_COLS}
FROM links l
JOIN items i ON i.id = l.to_id AND i.deleted_at IS NULL
LEFT JOIN journals j ON j.item_id = i.id
WHERE l.from_id = ? AND l.deleted_at IS NULL
ORDER BY l.created_at`;

/** The items that link to one item. */
export const LINKS_TO_SQL = `
SELECT ${LINK_COLS}
FROM links l
JOIN items i ON i.id = l.from_id AND i.deleted_at IS NULL
LEFT JOIN journals j ON j.item_id = i.id
WHERE l.to_id = ? AND l.deleted_at IS NULL
ORDER BY l.created_at`;

export const LINK_TABLES = ['links', 'items', 'journals'] as const;

/** Links one item to another. Linking the same pair twice does nothing. */
export async function addLink(
	db: Db,
	deviceId: string,
	fromId: string,
	toId: string
): Promise<void> {
	if (fromId === toId) return;
	const existing = await db.query<{ id: string; deleted_at: number | null }>(
		'SELECT id, deleted_at FROM links WHERE from_id = ? AND to_id = ?',
		[fromId, toId]
	);
	const tx = new Tx(deviceId);
	if (existing.length) {
		if (existing[0].deleted_at === null) return;
		tx.update('links', { id: existing[0].id }, { deleted_at: null }, fromId, existing[0].id);
	} else {
		const id = newId(tx.at);
		tx.insert('links', { id, from_id: fromId, to_id: toId, created_at: tx.at }, fromId);
	}
	await tx.commit(db);
}

export async function removeLink(
	db: Db,
	deviceId: string,
	linkId: string,
	fromId: string
): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('links', { id: linkId }, { deleted_at: tx.at }, fromId, linkId);
	await tx.commit(db);
}

/** What to show for an item in a short list: its title, or the start of its text. */
export function itemLabel(item: { title: string; body: string }): string {
	const text = item.title || item.body.split('\n')[0];
	return text.length > 80 ? text.slice(0, 77) + '…' : text;
}
