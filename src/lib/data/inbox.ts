// The inbox: captures that have no kind yet. Sorting one gives it a kind.

import type { ItemKind } from '#lib/design/kinds.js';
import type { Db } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import type { Day } from '#lib/utils/dates.js';
import { parseIngredient } from '#lib/grocery/ingredients.js';
import { addGrocery } from './grocery';
import { saveJournal } from './journal';
import { mentionPeople, readRefs, tagItem } from './refs';
import { hostOf } from './saved';

export interface CaptureRow {
	id: string;
	title: string;
	body: string;
	created_at: number;
	/** For a capture that was spoken: how long its recording is. Null for one that was typed. */
	heard_ms: number | null;
}

export const INBOX_SQL = `
SELECT i.id, i.title, i.body, i.created_at, r.duration_ms AS heard_ms
FROM items i
LEFT JOIN recordings r ON r.item_id = i.id
WHERE i.kind = 'capture' AND i.deleted_at IS NULL
ORDER BY i.created_at DESC, i.n DESC`;

/** What a capture can become. A project or a checklist is made on its own screen. */
export type SortKind = Extract<
	ItemKind,
	'todo' | 'note' | 'journal' | 'event' | 'saved' | 'grocery' | 'buy'
>;

const URL_RE = /\bhttps?:\/\/\S+/i;
const TIME_RE = /(^|\s)([01]?\d|2[0-3]):[0-5]\d(\s|$)/;
const QUESTION_RE = /\?\s*$/;
const TODO_RE =
	/^(ask|book|buy|call|check|email|fix|get|order|pay|plan|renew|reply|send|sort|write)\b/i;

/** A guess at what a capture is. The person always decides. */
export function suggestKind(text: string): SortKind {
	const t = text.trim();
	if (URL_RE.test(t)) return 'saved';
	if (TIME_RE.test(t)) return 'event';
	if (TODO_RE.test(t) || QUESTION_RE.test(t)) return 'todo';
	return 'note';
}

/**
 * Gives a capture its kind. A journal line goes into today's entry and the capture is put away.
 * "#name" and "@name" in the words become the item's tags and mentions, as they do in the bar.
 */
export async function sortCapture(
	db: Db,
	deviceId: string,
	id: string,
	kind: SortKind,
	today: Day
): Promise<void> {
	const rows = await db.query<CaptureRow>(
		`SELECT id, title, body, created_at FROM items WHERE id = ? AND kind = 'capture' AND deleted_at IS NULL`,
		[id]
	);
	const capture = rows[0];
	if (!capture) return;

	if (kind === 'journal') {
		const existing = await db.query<{ body: string }>(
			`SELECT i.body FROM journals j JOIN items i ON i.id = j.item_id WHERE j.day = ? AND i.deleted_at IS NULL`,
			[today]
		);
		const line = [capture.title, capture.body].filter(Boolean).join('\n\n');
		const body = existing[0]?.body ? `${existing[0].body}\n\n${line}` : line;
		await saveJournal(db, deviceId, today, body);
		const tx = new Tx(deviceId);
		tx.update('items', { id }, { deleted_at: tx.at }, id);
		await tx.commit(db);
		return;
	}

	if (kind === 'grocery') {
		// The thing goes on the grocery list, where one of the same name may already be. The capture is put away.
		// A capture that cannot be read as a thing to get stays in the inbox: nothing is lost.
		const refs = readRefs(capture.title);
		const thing = parseIngredient(refs.text || capture.title);
		if (!thing || !(await addGrocery(db, deviceId, { ...thing, tags: refs.tags }))) return;
		const away = new Tx(deviceId);
		away.update('items', { id }, { deleted_at: away.at }, id);
		await away.commit(db);
		return;
	}

	const tx = new Tx(deviceId);
	// A capture that is only a tag keeps its words: an item needs a name.
	const refs = readRefs(capture.title);
	const words = refs.text || capture.title;
	if (kind === 'buy') {
		const m = URL_RE.exec(words);
		const url = m ? m[0] : null;
		const title = m ? words.replace(m[0], '').trim() || hostOf(m[0]) : words;
		tx.update('items', { id }, { kind, title }, id);
		tx.insert('todos', { item_id: id }, id);
		tx.insert('buys', { item_id: id, url, shop: url ? hostOf(url) : '' }, id);
	} else if (kind === 'saved') {
		const m = URL_RE.exec(words);
		const url = m ? m[0] : null;
		const title = m ? words.replace(m[0], '').trim() || m[0] : words;
		tx.update('items', { id }, { kind, title }, id);
		tx.insert('media', { item_id: id, url, media_kind: 'link', status: 'todo' }, id);
	} else {
		tx.update('items', { id }, { kind, title: words }, id);
		if (kind === 'todo') tx.insert('todos', { item_id: id, due_day: today }, id);
		if (kind === 'event') tx.insert('events', { item_id: id, day: today }, id);
	}
	await tagItem(db, tx, id, refs.tags);
	await mentionPeople(db, tx, id, refs.people);
	await tx.commit(db);
}
