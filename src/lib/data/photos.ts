// The photos of a day in the journal. They belong to the day's entry, and a day that has
// only photos has an entry with no text. A photo is stored as it is given here: making it
// smaller is done before, in the browser.

import type { Db } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import type { Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';

export interface NewPhoto {
	mime: string;
	width: number;
	height: number;
	bytes: Uint8Array;
	/** When it was added. Defaults to now. */
	at?: number;
}

export interface PhotoRow {
	id: string;
	mime: string;
	width: number;
	height: number;
	created_at: number;
}

/** The photos of a day, in the order they were added. Without their bytes: see `photoBytes`. */
export const PHOTOS_SQL = `
SELECT p.id, p.mime, p.width, p.height, p.created_at
FROM journal_photos p
JOIN journals j ON j.item_id = p.item_id
JOIN items i ON i.id = p.item_id
WHERE i.deleted_at IS NULL AND j.day = ?
ORDER BY p.created_at, p.id`;

export const PHOTO_TABLES = ['journal_photos', 'journals', 'items'] as const;

/** A photo larger than this is not stored. One that was made smaller first is far below it. */
export const PHOTO_MAX_BYTES = 8 * 1024 * 1024;

/**
 * Adds a photo to a day. The day gets an entry if it has none: an entry with no text yet.
 * Returns the photo's ID, or null when there is nothing to store or it is too large.
 */
export async function addPhoto(
	db: Db,
	deviceId: string,
	day: Day,
	photo: NewPhoto
): Promise<string | null> {
	if (photo.bytes.byteLength === 0 || photo.bytes.byteLength > PHOTO_MAX_BYTES) return null;
	const at = photo.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const existing = await db.query<{ id: string }>(
		`SELECT i.id FROM journals j JOIN items i ON i.id = j.item_id WHERE j.day = ? AND i.deleted_at IS NULL`,
		[day]
	);
	let entry = existing[0]?.id;
	if (!entry) {
		entry = newId(at);
		tx.insert(
			'items',
			{ id: entry, kind: 'journal', title: '', body: '', created_at: at, updated_at: at },
			entry
		);
		tx.insert('journals', { item_id: entry, day }, entry);
	}
	const id = newId(at);
	// Not logged: a photo stays on this device.
	tx.raw(
		'INSERT INTO journal_photos (id, item_id, mime, width, height, bytes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)',
		[id, entry, photo.mime, Math.round(photo.width), Math.round(photo.height), photo.bytes, at],
		['journal_photos']
	);
	await tx.commit(db);
	return id;
}

/** The picture itself, or null when the photo is gone. */
export async function photoBytes(
	db: Db,
	id: string
): Promise<{ mime: string; bytes: Uint8Array } | null> {
	const rows = await db.query<{ mime: string; bytes: Uint8Array }>(
		'SELECT mime, bytes FROM journal_photos WHERE id = ?',
		[id]
	);
	return rows[0] ?? null;
}

/** Removes one photo. It is not kept anywhere. */
export async function removePhoto(db: Db, deviceId: string, id: string): Promise<void> {
	const tx = new Tx(deviceId);
	tx.raw('DELETE FROM journal_photos WHERE id = ?', [id], ['journal_photos']);
	await tx.commit(db);
}

/** Deletes a day's entry: its text is emptied and its photos are removed. */
export async function clearEntry(db: Db, deviceId: string, day: Day): Promise<void> {
	const existing = await db.query<{ id: string; body: string }>(
		`SELECT i.id, i.body FROM journals j JOIN items i ON i.id = j.item_id WHERE j.day = ? AND i.deleted_at IS NULL`,
		[day]
	);
	const entry = existing[0];
	if (!entry) return;
	const tx = new Tx(deviceId);
	if (entry.body !== '') tx.update('items', { id: entry.id }, { body: '' }, entry.id);
	tx.raw('DELETE FROM journal_photos WHERE item_id = ?', [entry.id], ['journal_photos']);
	await tx.commit(db);
}

/** "1 photo", "3 photos". */
export const photoText = (n: number): string => (n === 1 ? '1 photo' : `${n} photos`);
