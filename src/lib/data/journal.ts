// The journal: one entry for each day.

import type { Db } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import type { Day } from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';

/** Writes the whole text of a day's entry, making the entry if the day has none. */
export async function saveJournal(db: Db, deviceId: string, day: Day, body: string): Promise<void> {
	const existing = await db.query<{ id: string; body: string }>(
		`SELECT i.id, i.body FROM journals j JOIN items i ON i.id = j.item_id WHERE j.day = ? AND i.deleted_at IS NULL`,
		[day]
	);
	const tx = new Tx(deviceId);
	if (existing.length) {
		if (existing[0].body === body) return;
		tx.update('items', { id: existing[0].id }, { body }, existing[0].id);
	} else {
		if (body.trim() === '') return;
		const id = newId(tx.at);
		tx.insert(
			'items',
			{ id, kind: 'journal', title: '', body, created_at: tx.at, updated_at: tx.at },
			id
		);
		tx.insert('journals', { item_id: id, day }, id);
	}
	await tx.commit(db);
}
