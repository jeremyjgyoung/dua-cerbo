import { describe, expect, it } from 'vitest';
import { openTestDb } from '#lib/db/test-db.js';
import { buildExport } from './export';
import { ENTRIES_SQL, ENTRY_DAYS_SQL, ENTRY_SQL, saveJournal, type EntryRow } from './journal';
import {
	PHOTOS_SQL,
	PHOTO_MAX_BYTES,
	addPhoto,
	clearEntry,
	photoBytes,
	photoText,
	removePhoto,
	type PhotoRow
} from './photos';

const DEVICE = 'test-device';
const DAY = '2026-12-20';
const T0 = new Date(2026, 11, 20, 21, 0).getTime();
const picture = (n: number, at = T0) => ({
	mime: 'image/jpeg',
	width: 1600,
	height: 1200,
	bytes: new Uint8Array([255, 216, 255, n]),
	at
});

describe('the photos of a day in the journal', () => {
	it('make an entry for a day that has no text, and the day counts as written', async () => {
		const db = await openTestDb();
		const id = (await addPhoto(db, DEVICE, DAY, picture(1)))!;
		const rows = await db.query<PhotoRow>(PHOTOS_SQL, [DAY]);
		expect(rows).toEqual([{ id, mime: 'image/jpeg', width: 1600, height: 1200, created_at: T0 }]);
		expect(Array.from((await photoBytes(db, id))!.bytes)).toEqual([255, 216, 255, 1]);
		const [entry] = await db.query<EntryRow>(ENTRY_SQL, [DAY]);
		expect(entry).toMatchObject({ day: DAY, body: '', photos: 1 });
		expect(await db.query(ENTRY_DAYS_SQL, [DAY, DAY])).toEqual([{ day: DAY }]);
		expect((await db.query<EntryRow>(ENTRIES_SQL, [8])).map((e) => e.day)).toEqual([DAY]);
	});

	it('go with the entry the day already has, in the order they were added', async () => {
		const db = await openTestDb();
		await saveJournal(db, DEVICE, DAY, 'A walk on the beach.');
		const a = (await addPhoto(db, DEVICE, DAY, picture(1, T0)))!;
		const b = (await addPhoto(db, DEVICE, DAY, picture(2, T0 + 5)))!;
		expect((await db.query<PhotoRow>(PHOTOS_SQL, [DAY])).map((p) => p.id)).toEqual([a, b]);
		expect(await db.query(`SELECT COUNT(*) AS n FROM items WHERE kind = 'journal'`)).toEqual([
			{ n: 1 }
		]);
		// The text is still saved as before.
		await saveJournal(db, DEVICE, DAY, 'A walk on the beach, and a swim.');
		expect((await db.query<EntryRow>(ENTRY_SQL, [DAY]))[0]).toMatchObject({
			body: 'A walk on the beach, and a swim.',
			photos: 2
		});

		await removePhoto(db, DEVICE, a);
		expect((await db.query<PhotoRow>(PHOTOS_SQL, [DAY])).map((p) => p.id)).toEqual([b]);
		expect(await photoBytes(db, a)).toBeNull();
	});

	it('are not stored when they are empty or too large, and are not in the change log', async () => {
		const db = await openTestDb();
		expect(await addPhoto(db, DEVICE, DAY, { ...picture(1), bytes: new Uint8Array() })).toBeNull();
		expect(
			await addPhoto(db, DEVICE, DAY, {
				...picture(1),
				bytes: new Uint8Array(PHOTO_MAX_BYTES + 1)
			})
		).toBeNull();
		expect(await db.query(ENTRY_SQL, [DAY])).toEqual([]);
		await addPhoto(db, DEVICE, DAY, picture(1));
		const logged = await db.query<{ tbl: string }>('SELECT DISTINCT tbl FROM change_log');
		expect(logged.map((l) => l.tbl).sort()).toEqual(['items', 'journals']);
	});

	it('go when the entry is deleted, and then the day is not written', async () => {
		const db = await openTestDb();
		await saveJournal(db, DEVICE, DAY, 'A walk on the beach.');
		await addPhoto(db, DEVICE, DAY, picture(1));
		await clearEntry(db, DEVICE, DAY);
		expect(await db.query(PHOTOS_SQL, [DAY])).toEqual([]);
		expect(await db.query(ENTRY_DAYS_SQL, [DAY, DAY])).toEqual([]);
		expect(await db.query(`SELECT COUNT(*) AS n FROM journal_photos`)).toEqual([{ n: 0 }]);
	});

	it('are in the export, beside the entry that links to them', async () => {
		const db = await openTestDb();
		await saveJournal(db, DEVICE, DAY, 'A walk on the beach.');
		await addPhoto(db, DEVICE, DAY, picture(1, T0));
		await addPhoto(db, DEVICE, DAY, picture(2, T0 + 5));
		const files = await buildExport(db);
		expect(files.map((f) => f.path).sort()).toEqual([
			`journal/${DAY}.md`,
			`journal/photos/${DAY}-1.jpg`,
			`journal/photos/${DAY}-2.jpg`
		]);
		const entry = files.find((f) => f.path === `journal/${DAY}.md`)!;
		expect(entry.text).toContain('A walk on the beach.');
		expect(entry.text).toContain(`![Photo 1](photos/${DAY}-1.jpg)`);
		expect(entry.text).toContain(`![Photo 2](photos/${DAY}-2.jpg)`);
		expect(Array.from(files.find((f) => f.path.endsWith('-2.jpg'))!.bytes!)).toEqual([
			255, 216, 255, 2
		]);
	});

	it('are counted in words', () => {
		expect(photoText(1)).toBe('1 photo');
		expect(photoText(3)).toBe('3 photos');
	});
});
