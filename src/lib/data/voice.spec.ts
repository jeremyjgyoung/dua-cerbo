import { describe, expect, it } from 'vitest';
import { openTestDb } from '#lib/db/test-db.js';
import { INBOX_SQL, sortCapture, type CaptureRow } from './inbox';
import { PEOPLE_COL, TAGS_COL } from './refs';
import { deleteItem } from './tasks';
import { addHeard, lengthText, recordingOf, tidyWords } from './voice';

const DEVICE = 'test-device';
const TODAY = '2026-12-17';
const SOUND = new Uint8Array([26, 69, 223, 163, 1, 2, 3]);

const heard = (words: string, audio: Uint8Array | null = SOUND) => ({
	words,
	audio,
	mime: 'audio/webm;codecs=opus',
	durationMs: 6200
});

describe('what was said', () => {
	it('is kept as one capture in the inbox, with its recording', async () => {
		const db = await openTestDb();
		const id = await addHeard(db, DEVICE, heard('  ask mira if the cabin\n is free '));
		const rows = await db.query<CaptureRow>(INBOX_SQL);
		expect(rows.map((r) => [r.id, r.title, r.heard_ms])).toEqual([
			[id, 'Ask mira if the cabin is free', 6200]
		]);
		const rec = await recordingOf(db, id!);
		expect(rec?.mime).toBe('audio/webm;codecs=opus');
		expect(Array.from(rec!.audio)).toEqual(Array.from(SOUND));
	});

	it('is kept with no words when only the sound was caught', async () => {
		const db = await openTestDb();
		const id = await addHeard(db, DEVICE, heard(''));
		const rows = await db.query<CaptureRow>(INBOX_SQL);
		expect(rows.map((r) => [r.id, r.title, r.heard_ms])).toEqual([[id, '', 6200]]);
	});

	it('is kept as a plain capture when the sound could not be recorded', async () => {
		const db = await openTestDb();
		const id = await addHeard(db, DEVICE, heard('call the bank', null));
		const rows = await db.query<CaptureRow>(INBOX_SQL);
		expect(rows.map((r) => [r.title, r.heard_ms])).toEqual([['Call the bank', null]]);
		expect(await recordingOf(db, id!)).toBeNull();
	});

	it('is not kept when there are no words and no sound', async () => {
		const db = await openTestDb();
		expect(await addHeard(db, DEVICE, heard('  ', new Uint8Array()))).toBeNull();
		expect(await db.query(INBOX_SQL)).toEqual([]);
	});

	it('is not written to the change log as sound', async () => {
		const db = await openTestDb();
		await addHeard(db, DEVICE, heard('call the bank'));
		const logged = await db.query<{ tbl: string }>('SELECT DISTINCT tbl FROM change_log');
		expect(logged.map((l) => l.tbl)).toEqual(['items']);
	});
});

describe('the recording of a capture', () => {
	it('goes when the capture gets a kind, and the words stay', async () => {
		const db = await openTestDb();
		const id = (await addHeard(db, DEVICE, heard('call the bank')))!;
		await sortCapture(db, DEVICE, id, 'todo', TODAY);
		expect(await recordingOf(db, id)).toBeNull();
		const kept = await db.query<{ kind: string; title: string }>(
			'SELECT kind, title FROM items WHERE id = ?',
			[id]
		);
		expect(kept).toEqual([{ kind: 'todo', title: 'Call the bank' }]);
	});

	it('has its "#tag" and "@person" made into a tag and a mention when it gets a kind', async () => {
		const db = await openTestDb();
		const id = (await addHeard(db, DEVICE, heard('Pick up the leftovers #food @sam')))!;
		await sortCapture(db, DEVICE, id, 'todo', TODAY);
		const kept = await db.query<{ title: string; tags: string; people: string }>(
			`SELECT i.title, ${TAGS_COL} AS tags, ${PEOPLE_COL} AS people FROM items i WHERE i.id = ?`,
			[id]
		);
		expect(kept).toEqual([{ title: 'Pick up the leftovers', tags: 'food', people: 'sam' }]);

		// A capture that is only a tag keeps its words as its name.
		const only = (await addHeard(db, DEVICE, heard('#food')))!;
		await sortCapture(db, DEVICE, only, 'note', TODAY);
		const note = await db.query<{ title: string; tags: string }>(
			`SELECT i.title, ${TAGS_COL} AS tags FROM items i WHERE i.id = ?`,
			[only]
		);
		expect(note).toEqual([{ title: '#food', tags: 'food' }]);
	});

	it('goes when the capture is put into the journal or discarded', async () => {
		const db = await openTestDb();
		const a = (await addHeard(db, DEVICE, heard('slept badly')))!;
		const b = (await addHeard(db, DEVICE, heard('never mind')))!;
		await sortCapture(db, DEVICE, a, 'journal', TODAY);
		await deleteItem(db, DEVICE, b);
		expect(await recordingOf(db, a)).toBeNull();
		expect(await recordingOf(db, b)).toBeNull();
	});

	it('stays while the capture stays in the inbox', async () => {
		const db = await openTestDb();
		// "500 g" cannot be read as a thing to get, so it is not placed.
		const id = (await addHeard(db, DEVICE, heard('500 g')))!;
		await sortCapture(db, DEVICE, id, 'grocery', TODAY);
		expect(await db.query(INBOX_SQL)).toHaveLength(1);
		expect(await recordingOf(db, id)).not.toBeNull();
	});
});

describe('the words about a recording', () => {
	it('makes the words one line with a capital first', () => {
		expect(tidyWords(' buy   oat milk\n')).toBe('Buy oat milk');
		expect(tidyWords('   ')).toBe('');
	});

	it('says how long it is', () => {
		expect(lengthText(400)).toBe('1 second');
		expect(lengthText(6200)).toBe('6 seconds');
		expect(lengthText(72_000)).toBe('1 min 12 s');
		expect(lengthText(120_000)).toBe('2 min');
	});
});
