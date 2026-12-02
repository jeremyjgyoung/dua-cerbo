// Media, the items of kind 'saved': a note with a source attached. Articles, videos, podcasts, books, images, files and links.

import type { Db } from '#lib/db/driver.js';
import { Tx, type Row } from '#lib/db/tx.js';
import { TAGS_COL } from './refs';

export const MEDIA_KINDS = [
	'link',
	'article',
	'video',
	'podcast',
	'book',
	'image',
	'file'
] as const;
export type MediaKind = (typeof MEDIA_KINDS)[number];
export type MediaStatus = 'todo' | 'going' | 'done';

export const STATUS_TEXT: Record<MediaStatus, string> = {
	todo: 'not started',
	going: 'started',
	done: 'finished'
};

export interface SavedItemRow {
	id: string;
	title: string;
	body: string;
	url: string | null;
	media_kind: MediaKind;
	length_text: string | null;
	status: MediaStatus;
	created_at: number;
	updated_at: number;
	tags: string | null;
}

const SELECT = `
SELECT i.id, i.title, i.body, m.url, m.media_kind, m.length_text, m.status, i.created_at, i.updated_at,
	${TAGS_COL} AS tags
FROM items i JOIN media m ON m.item_id = i.id
WHERE i.deleted_at IS NULL`;

/** Newest first. Pass '' twice for every kind, or one kind twice. */
export const SAVED_SQL = `${SELECT} AND (? = '' OR m.media_kind = ?) ORDER BY i.created_at DESC, i.n DESC`;
export const SAVED_ONE_SQL = `${SELECT} AND i.id = ?`;

export const SAVED_KINDS_SQL = `
SELECT m.media_kind, COUNT(*) AS n
FROM items i JOIN media m ON m.item_id = i.id
WHERE i.deleted_at IS NULL
GROUP BY m.media_kind`;

export const SAVED_TABLES = ['items', 'media', 'item_tags', 'tags'] as const;

export interface MediaPatch {
	url?: string | null;
	media_kind?: MediaKind;
	length_text?: string | null;
	status?: MediaStatus;
}

export async function updateMedia(
	db: Db,
	deviceId: string,
	id: string,
	patch: MediaPatch
): Promise<void> {
	const row: Row = {};
	if (patch.url !== undefined) row.url = patch.url?.trim() || null;
	if (patch.media_kind !== undefined) row.media_kind = patch.media_kind;
	if (patch.length_text !== undefined) row.length_text = patch.length_text?.trim() || null;
	if (patch.status !== undefined) row.status = patch.status;
	const tx = new Tx(deviceId);
	tx.update('media', { item_id: id }, row, id);
	if (tx.stmts.length === 0) return;
	await tx.commit(db);
}

/** "example.com" from a link, for showing where something came from. */
export function hostOf(url: string | null): string {
	if (!url) return '';
	try {
		return new URL(url).hostname.replace(/^www\./, '');
	} catch {
		return '';
	}
}
