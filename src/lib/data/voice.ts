// What was said: a capture made by voice, and its recording.
// The words go into the inbox as any capture does. The recording waits with them
// until the capture gets a kind or is discarded; the database removes it then.

import type { Db } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import { newId } from '#lib/utils/ids.js';

export interface Heard {
	/** The words that were heard. Empty when the browser could not turn the sound into words. */
	words: string;
	/** The sound, or null when the browser could not record it. */
	audio: Uint8Array | null;
	mime: string;
	durationMs: number;
	/** When it was said. Defaults to now. */
	at?: number;
}

/** The words as a title: one line, and a capital first. */
export function tidyWords(words: string): string {
	const t = words.replace(/\s+/g, ' ').trim();
	return t ? t[0].toUpperCase() + t.slice(1) : '';
}

/** "6 seconds", "1 min 12 s": how long a recording is, in words. */
export function lengthText(ms: number): string {
	const s = Math.max(1, Math.round(ms / 1000));
	if (s < 60) return s === 1 ? '1 second' : `${s} seconds`;
	const rest = s % 60;
	return `${Math.floor(s / 60)} min${rest ? ` ${rest} s` : ''}`;
}

/**
 * Keeps what was said as one capture in the inbox, with its recording.
 * Returns null when there is nothing to keep: no words and no sound.
 */
export async function addHeard(db: Db, deviceId: string, heard: Heard): Promise<string | null> {
	const title = tidyWords(heard.words);
	const audio = heard.audio && heard.audio.byteLength > 0 ? heard.audio : null;
	if (!title && !audio) return null;

	const at = heard.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const id = newId(at);
	tx.insert('items', { id, kind: 'capture', title, body: '', created_at: at, updated_at: at }, id);
	if (audio) {
		// Not logged: a recording stays on this device.
		tx.raw(
			'INSERT INTO recordings (item_id, mime, duration_ms, audio) VALUES (?, ?, ?, ?)',
			[id, heard.mime, Math.round(heard.durationMs), audio],
			['recordings']
		);
	}
	await tx.commit(db);
	return id;
}

export interface Recording {
	mime: string;
	duration_ms: number;
	audio: Uint8Array;
}

/** The recording of a capture, or null when it has none (it was typed, or it has been placed). */
export async function recordingOf(db: Db, itemId: string): Promise<Recording | null> {
	const rows = await db.query<Recording>(
		'SELECT mime, duration_ms, audio FROM recordings WHERE item_id = ?',
		[itemId]
	);
	return rows[0] ?? null;
}
