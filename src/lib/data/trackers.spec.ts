import { describe, expect, it } from 'vitest';
import { parseBar } from '#lib/bar/parse.js';
import type { Db } from '#lib/db/driver.js';
import { openTestDb } from '#lib/db/test-db.js';
import { clockTime } from '#lib/utils/dates.js';
import { EXPORT_SQL, exportFiles } from './export';
import { SEARCH_SQL, ftsQuery, type Hit } from './search';
import {
	elapsedText,
	matchTracker,
	parseLog,
	parseTrack,
	parseWait,
	readAmount,
	waitText,
	wholeDays
} from './tracker-words';
import {
	ALERTS_SQL,
	LOGS_OF_SQL,
	LOGS_SQL,
	TRACKERS_SQL,
	addAlert,
	addLog,
	addTracker,
	afterAlert,
	alertDue,
	buttonWord,
	cleanVerb,
	dayBlocks,
	dayCells,
	factsOf,
	logNow,
	nextAlert,
	outOfQuiet,
	removeAlert,
	removeLog,
	statusOf,
	summaryText,
	trackerViews,
	updateTracker,
	usualWait,
	waitsOf,
	type AlertRow,
	type LogRow,
	type TrackerRow
} from './trackers';

const DEVICE = 'test-device';
/** A local time in November 2026. The 28th is a Saturday. */
const at = (day: number, time = '12:00'): number => {
	const [h, m] = time.split(':').map(Number);
	return new Date(2026, 10, day, h, m).getTime();
};
const NOW = at(28, '15:10');

let n = 0;
const moment = (day: number, time = '09:00'): LogRow => ({
	id: `log-${++n}`,
	item_id: 't',
	started_at: at(day, time),
	ended_at: at(day, time),
	amount: null
});
const span = (day: number, from: string, to: string | null): LogRow => ({
	id: `log-${++n}`,
	item_id: 't',
	started_at: at(day, from),
	ended_at: to === null ? null : at(day, to),
	amount: null
});
const alert = (patch: Partial<AlertRow>): AlertRow => ({
	id: `alert-${++n}`,
	item_id: 't',
	kind: 'after',
	minutes: null,
	from_start: 0,
	at_time: null,
	again_min: null,
	position: 1,
	...patch
});
const PLAIN = { quiet_from: null, quiet_to: null, snoozed_until: null, stopped_at: null };
const every = (days: number, atTime: string | null = '09:00') =>
	alert({ minutes: days * 1440, at_time: atTime });

describe('lengths of time as words', () => {
	it('reads what people type', () => {
		expect(parseWait('7 days')).toBe(7 * 1440);
		expect(parseWait('1h 45m')).toBe(105);
		expect(parseWait('90 min')).toBe(90);
		expect(parseWait('2 weeks')).toBe(14 * 1440);
		expect(parseWait('every 3 days')).toBe(3 * 1440);
		expect(parseWait('1.5h')).toBe(90);
		expect(parseWait('every day')).toBe(1440);
		expect(parseWait('7 days after the last time')).toBe(7 * 1440);
	});
	it('says no to text that is not a length of time', () => {
		expect(parseWait('')).toBeNull();
		expect(parseWait('soon')).toBeNull();
		expect(parseWait('3 monsteras')).toBeNull();
		expect(parseWait('0m')).toBeNull();
	});
	it('writes them back', () => {
		expect(waitText(105)).toBe('1h 45m');
		expect(waitText(180)).toBe('3h');
		expect(waitText(45)).toBe('45m');
		expect(waitText(3 * 1440)).toBe('3 days');
		expect(waitText(1440)).toBe('1 day');
		expect(waitText(1500)).toBe('1d 1h');
		expect(elapsedText(45 * 60_000 + 59_000)).toBe('45m');
		expect(elapsedText(26 * 3_600_000 + 20 * 60_000)).toBe('1d 2h');
	});
});

describe('the small readers', () => {
	it('tells a wait of whole days from a shorter one', () => {
		expect(wholeDays(1440)).toBe(true);
		expect(wholeDays(3 * 1440)).toBe(true);
		expect(wholeDays(1500)).toBe(false);
		expect(wholeDays(90)).toBe(false);
		expect(wholeDays(0)).toBe(false);
		expect(wholeDays(null)).toBe(false);
	});
	it('reads an amount with a point or a comma, and no number as nothing', () => {
		expect(readAmount('250')).toBe(250);
		expect(readAmount(' 8,5 ')).toBe(8.5);
		expect(readAmount('8.5')).toBe(8.5);
		expect(readAmount('')).toBeNull();
		expect(readAmount('a lot')).toBeNull();
	});
	it('gives a wait in days a time of day, in the morning unless one is given', () => {
		expect(afterAlert(3 * 1440)).toEqual({ kind: 'after', minutes: 3 * 1440, atTime: '09:00' });
		expect(afterAlert(1440, '08:30').atTime).toBe('08:30');
		expect(afterAlert(1440, '').atTime).toBe('09:00');
		// A shorter wait counts hours: it has no time of day, even when one is given.
		expect(afterAlert(105)).toEqual({ kind: 'after', minutes: 105, atTime: null });
		expect(afterAlert(105, '08:30').atTime).toBeNull();
	});
});

describe('what the bar reads', () => {
	it('reads /track with a wait as a tracker and its first alert', () => {
		expect(parseTrack('water the monstera every 7 days')).toMatchObject({
			title: 'water the monstera',
			waitMin: 7 * 1440,
			atTime: null
		});
		expect(parseTrack('feeds after 3h')).toMatchObject({ title: 'feeds', waitMin: 180 });
		expect(parseTrack('water filter every 60 days at 8:30')).toMatchObject({
			title: 'water filter',
			waitMin: 60 * 1440,
			atTime: '08:30'
		});
		// Words that only look like a wait stay in the name.
		expect(parseTrack('call mum after dinner')).toMatchObject({
			title: 'call mum after dinner',
			waitMin: null
		});
		expect(parseBar('/track water the ferns every 3 days #plants', '2026-11-28')).toMatchObject({
			mode: 'add',
			title: 'water the ferns',
			waitMin: 3 * 1440,
			tags: ['plants']
		});
		expect(parseBar('/track naps', '2026-11-28')).toMatchObject({ title: 'naps', waitMin: null });
	});

	it('reads /log as a time of a tracker, not as a new item', () => {
		expect(parseBar('/log watered the ferns', '2026-11-28')).toMatchObject({
			mode: 'log',
			query: 'watered the ferns'
		});
		expect(parseBar('/logs', '2026-11-28').mode).toBe('menu');

		expect(parseLog('watered the ferns', '2026-11-28', NOW)).toEqual({
			query: 'watered the ferns',
			start: null,
			end: null,
			amount: null
		});
		const nap = parseLog('nap 12:50 to 14:25', '2026-11-28', NOW);
		expect(nap.query).toBe('nap');
		expect(clockTime(nap.start!)).toBe('12:50');
		expect(clockTime(nap.end!)).toBe('14:25');
		expect(nap.end! - nap.start!).toBe(95 * 60_000);
	});

	it('takes a time that has not come yet today as yesterday', () => {
		const late = parseLog('fed at 22:40', '2026-11-28', NOW);
		expect(late.start).toBe(at(27, '22:40'));
		// A nap over midnight: the start is the day before the end.
		const night = parseLog('nap 23:30 to 01:15', '2026-11-28', NOW);
		expect(night.start).toBe(at(27, '23:30'));
		expect(night.end).toBe(at(28, '01:15'));
	});

	it('reads an amount, with or without a space before the unit', () => {
		expect(parseLog('water 250 ml', '2026-11-28', NOW)).toMatchObject({ amount: 250 });
		expect(parseLog('water 0,5l at 9:00', '2026-11-28', NOW)).toMatchObject({
			amount: 0.5,
			start: at(28, '09:00')
		});
	});

	it('finds the tracker that the words name', () => {
		const list = [
			{ title: 'Water the monstera' },
			{ title: 'Water the ferns' },
			{ title: 'Naps' },
			{ title: 'Water filter' }
		];
		expect(matchTracker('watered the ferns', list)?.title).toBe('Water the ferns');
		expect(matchTracker('nap', list)?.title).toBe('Naps');
		expect(matchTracker('monstera', list)?.title).toBe('Water the monstera');
		expect(matchTracker('filter', list)?.title).toBe('Water filter');
		expect(matchTracker('the', list)).toBeNull();
		expect(matchTracker('laundry', list)).toBeNull();
	});
});

describe('when an alert is due', () => {
	it('counts hours and minutes from the end of the last log', () => {
		const naps = [span(28, '09:05', '10:20'), span(28, '12:50', '14:25')];
		const a = alert({ minutes: 105 });
		expect(alertDue(a, factsOf(naps), NOW)).toBe(at(28, '16:10'));
		// Counted from the start instead.
		expect(alertDue({ ...a, from_start: 1 }, factsOf(naps), NOW)).toBe(at(28, '14:35'));
	});

	it('counts whole days from the day of the last log, and comes at a time of that day', () => {
		const f = factsOf([moment(21, '18:40')]);
		expect(alertDue(every(7), f, NOW)).toBe(at(28, '09:00'));
		expect(alertDue(every(7, null), f, NOW)).toBe(at(28, '00:00'));
	});

	it('has nothing to count from before the first log, or while a span runs', () => {
		expect(alertDue(every(3), factsOf([]), NOW)).toBeNull();
		const running = factsOf([span(28, '12:50', '14:25'), span(28, '14:40', null)]);
		expect(alertDue(alert({ minutes: 105 }), running, NOW)).toBeNull();
		// The alert for a span that runs too long counts from its start.
		expect(alertDue(alert({ kind: 'running', minutes: 120 }), running, NOW)).toBe(at(28, '16:40'));
		expect(alertDue(alert({ kind: 'running', minutes: 120 }), factsOf([]), NOW)).toBeNull();
	});

	it('comes at a time of day until the day has a log', () => {
		const a = alert({ kind: 'at', at_time: '20:00' });
		expect(alertDue(a, factsOf([moment(27)]), NOW)).toBe(at(28, '20:00'));
		expect(alertDue(a, factsOf([moment(28, '08:00')]), NOW)).toBe(at(29, '20:00'));
	});

	it('waits for the end of the quiet hours', () => {
		expect(outOfQuiet(at(28, '20:30'), '19:00', '07:00')).toBe(at(29, '07:00'));
		expect(outOfQuiet(at(28, '03:00'), '19:00', '07:00')).toBe(at(28, '07:00'));
		expect(outOfQuiet(at(28, '16:10'), '19:00', '07:00')).toBe(at(28, '16:10'));
		expect(outOfQuiet(at(28, '13:30'), '13:00', '14:00')).toBe(at(28, '14:00'));
		expect(outOfQuiet(at(28, '20:30'), null, null)).toBe(at(28, '20:30'));
	});

	it('takes the alert that comes first, moved by "later", and none when stopped', () => {
		const f = factsOf([span(28, '12:50', '14:25')]);
		const alerts = [alert({ minutes: 105 }), alert({ kind: 'at', at_time: '15:30' })];
		expect(nextAlert(PLAIN, alerts, f, NOW)?.at).toBe(at(28, '16:10'));
		const quiet = { ...PLAIN, quiet_from: '16:00', quiet_to: '17:00' };
		expect(nextAlert(quiet, alerts, f, NOW)?.at).toBe(at(28, '17:00'));
		const later = { ...PLAIN, snoozed_until: at(28, '16:25') };
		expect(nextAlert(later, alerts, f, NOW)).toMatchObject({
			due: at(28, '16:10'),
			at: at(28, '16:25')
		});
		expect(nextAlert({ ...PLAIN, stopped_at: 1 }, alerts, f, NOW)).toBeNull();
	});
});

describe('where a tracker stands', () => {
	it('matches the design: the ferns are a day late, the monstera is due today', () => {
		const ferns = statusOf(PLAIN, [every(3)], factsOf([moment(24)]), NOW);
		expect(ferns).toMatchObject({
			sinceText: '4 days',
			ofText: 'of 3 days',
			percent: 100,
			over: true,
			due: true,
			nextText: '1 day late',
			late: true
		});
		const monstera = statusOf(PLAIN, [every(7)], factsOf([moment(21)]), NOW);
		expect(monstera).toMatchObject({
			sinceText: '7 days',
			ofText: 'of 7 days',
			over: false,
			due: true,
			nextText: 'today',
			late: false
		});
		const filter = statusOf(PLAIN, [every(60)], factsOf([moment(1)]), NOW);
		expect(filter).toMatchObject({ sinceText: '27 days', due: false, nextText: '31 Dec' });
	});

	it('matches the design: awake 45 minutes of 1h 45m, the alert is at 16:10', () => {
		const naps = statusOf(
			PLAIN,
			[alert({ minutes: 105 }), alert({ kind: 'running', minutes: 120 })],
			factsOf([span(28, '09:05', '10:20'), span(28, '12:50', '14:25')]),
			NOW
		);
		expect(naps).toMatchObject({
			running: false,
			sinceText: '45m',
			ofText: 'of 1h 45m',
			due: false,
			nextText: '16:10',
			late: false
		});
		expect(Math.round(naps.percent)).toBe(43);
	});

	it('measures a running span against its own alert', () => {
		const s = statusOf(
			PLAIN,
			[alert({ minutes: 105 }), alert({ kind: 'running', minutes: 120 })],
			factsOf([span(28, '12:40', null)]),
			NOW
		);
		expect(s).toMatchObject({
			running: true,
			sinceText: 'running 2h 30m',
			ofText: 'of 2h',
			over: true,
			due: true,
			nextText: '30m late'
		});
	});

	it('says so before the first log, and has no alert without a rule', () => {
		expect(statusOf(PLAIN, [every(3)], factsOf([]), NOW)).toMatchObject({
			sinceText: 'not logged yet',
			due: false,
			nextText: ''
		});
		expect(statusOf(PLAIN, [], factsOf([moment(20)]), NOW)).toMatchObject({
			sinceText: '8 days',
			ofText: '',
			next: null
		});
	});

	it('keeps counting how late it is while "later" hides the alert', () => {
		const s = statusOf(
			{ ...PLAIN, snoozed_until: at(29, '09:00') },
			[every(3)],
			factsOf([moment(24)]),
			NOW
		);
		expect(s).toMatchObject({ due: false, nextText: '1 day late', late: true });
	});
});

describe('the word on the log button', () => {
	it('is the plain word, or the one the tracker was given', () => {
		expect(buttonWord('moment', null, false)).toBe('Log it');
		expect(buttonWord('moment', 'Watered', false)).toBe('Watered');
		expect(buttonWord('moment', '  ', false)).toBe('Log it');
		// An amount needs its number first, whatever its word is.
		expect(buttonWord('amount', 'Drank', false)).toBe('Add amount');
	});
	it('turns the word for starting a span into the word for ending it', () => {
		expect(buttonWord('span', null, false)).toBe('Start');
		expect(buttonWord('span', null, true)).toBe('End it');
		expect(buttonWord('span', 'Start nap', false)).toBe('Start nap');
		expect(buttonWord('span', 'Start nap', true)).toBe('End nap');
		expect(buttonWord('span', 'Asleep', true)).toBe('End it');
	});
	it('stores a word trimmed and short, and no word as nothing', () => {
		expect(cleanVerb('  Watered ')).toBe('Watered');
		expect(cleanVerb('')).toBeNull();
		expect(cleanVerb(undefined)).toBeNull();
		expect(cleanVerb('x'.repeat(40))).toHaveLength(24);
	});
});

describe('the squares and the waits', () => {
	it('marks the days with a log, and the days that ended late', () => {
		// Watered on the 20th and the 24th, with an alert every 3 days.
		const cells = dayCells([moment(20), moment(24)], every(3), '2026-11-19', '2026-11-29', NOW);
		expect(cells.map((c) => c.state[0]).join('')).toBe(
			// 19 n(one), 20 l(ogged), 21 22 23 none (3 days is not late), 24 logged, 25 26 27 none, 28 late, 29 later
			'n' + 'l' + 'nnn' + 'l' + 'nnn' + 'l' + 'l'
		);
		expect(cells[9]).toEqual({ day: '2026-11-28', state: 'late' });
		expect(cells[10].state).toBe('later');
	});

	it('marks a day with no nap as late when the alert counts hours', () => {
		const cells = dayCells(
			[span(26, '12:00', '13:30'), span(28, '12:50', '14:25')],
			alert({ minutes: 105 }),
			'2026-11-26',
			'2026-11-28',
			NOW
		);
		expect(cells.map((c) => c.state)).toEqual(['logged', 'late', 'logged']);
	});

	it('lists the waits, newest first, with how late each one was', () => {
		const logs = [moment(8), moment(14), moment(21)];
		const waits = waitsOf(logs, every(6), NOW);
		expect(waits.map((w) => [w.days, w.late, w.at === null])).toEqual([
			[7, 1, true],
			[7, 1, false],
			[6, 0, false]
		]);
		expect(usualWait(waits)?.days).toBe(6);
		expect(usualWait([])).toBeNull();
		// A span that runs is not a wait.
		expect(waitsOf([span(28, '12:00', null)], null, NOW)).toEqual([]);
	});

	it('places the spans of a day on a strip from 06:00 to 20:00', () => {
		const naps = [
			span(28, '09:30', '11:00'),
			span(28, '13:00', '14:45'),
			span(27, '10:00', '11:00')
		];
		const day = dayBlocks(naps, '2026-11-28', 6, 20, NOW);
		expect(day.count).toBe(2);
		expect(day.ms).toBe((90 + 105) * 60_000);
		expect(day.blocks).toHaveLength(2);
		expect(day.blocks[0].left).toBeCloseTo(25);
		expect(day.blocks[1].left).toBeCloseTo(50);
		expect(day.blocks[1].width).toBeCloseTo(12.5);
	});
});

describe('trackers in the database', () => {
	const load = async (db: Db, now = NOW) =>
		trackerViews(
			await db.query<TrackerRow>(TRACKERS_SQL),
			await db.query<LogRow>(LOGS_SQL, [at(7), at(7)]),
			await db.query<AlertRow>(ALERTS_SQL),
			now
		);

	it('adds a tracker with its alerts and tags, as an item that search finds', async () => {
		const db = await openTestDb();
		const id = await addTracker(db, DEVICE, {
			title: 'Water the monstera',
			verb: ' Watered ',
			tags: ['plants'],
			alerts: [{ kind: 'after', minutes: 7 * 1440, atTime: '09:00' }],
			at: at(1)
		});
		const [v] = await load(db);
		expect(v.row).toMatchObject({
			id,
			title: 'Water the monstera',
			log_kind: 'moment',
			tags: 'plants',
			verb: 'Watered'
		});
		expect(v.alerts).toHaveLength(1);
		expect(v.status.sinceText).toBe('not logged yet');

		const hits = await db.query<Hit>(SEARCH_SQL, [ftsQuery('monstera')!, 5]);
		expect(hits.map((h) => h.kind)).toEqual(['tracker']);
		const space = (
			await db.query<{ value: string }>("SELECT value FROM meta WHERE key = 'space'")
		)[0];
		const files = exportFiles(await db.query(EXPORT_SQL, [space.value]));
		expect(files.map((f) => f.path)).toEqual(['trackers/water-the-monstera.md']);
	});

	it('logs a moment, and takes "later" back when it does', async () => {
		const db = await openTestDb();
		const id = await addTracker(db, DEVICE, {
			title: 'Water the ferns',
			alerts: [{ kind: 'after', minutes: 3 * 1440, atTime: '09:00' }],
			at: at(1)
		});
		await addLog(db, DEVICE, id, { start: at(24) }, at(24));
		await updateTracker(db, DEVICE, id, { snoozedUntil: at(29, '09:00') });
		let [v] = await load(db);
		expect(v.status).toMatchObject({ due: false, nextText: '1 day late' });

		expect(await logNow(db, DEVICE, id, null, NOW)).toBe('logged');
		[v] = await load(db);
		expect(v.row.snoozed_until).toBeNull();
		expect(v.logs).toHaveLength(2);
		expect(v.status).toMatchObject({ sinceText: '0 days', due: false, nextText: '1 Dec' });
	});

	it('starts a span and ends it with the same button', async () => {
		const db = await openTestDb();
		const id = await addTracker(db, DEVICE, {
			title: 'Naps',
			logKind: 'span',
			alerts: [
				{ kind: 'after', minutes: 105, againMin: 15 },
				{ kind: 'running', minutes: 120 }
			],
			at: at(1)
		});
		expect(await logNow(db, DEVICE, id, null, at(28, '12:50'))).toBe('started');
		let [v] = await load(db, at(28, '13:20'));
		expect(v.status).toMatchObject({ running: true, sinceText: 'running 30m', nextText: '14:50' });

		expect(await logNow(db, DEVICE, id, null, at(28, '14:25'))).toBe('ended');
		[v] = await load(db);
		expect(v.logs).toHaveLength(1);
		expect(v.status).toMatchObject({ running: false, sinceText: '45m', nextText: '16:10' });
		// A second press starts a new one. There is never more than one running.
		expect(await logNow(db, DEVICE, id, null, NOW)).toBe('started');
		expect(await logNow(db, DEVICE, id, null, NOW + 60_000)).toBe('ended');
	});

	it('keeps the last log of a tracker however old it is', async () => {
		const db = await openTestDb();
		const id = await addTracker(db, DEVICE, {
			title: 'Water filter',
			alerts: [{ kind: 'after', minutes: 60 * 1440, atTime: '09:00' }],
			at: at(1)
		});
		const old = new Date(2026, 9, 15, 10).getTime();
		await addLog(db, DEVICE, id, { start: new Date(2026, 7, 16, 10).getTime() }, old);
		await addLog(db, DEVICE, id, { start: old }, old);
		const [v] = await load(db);
		// Only the newest one before the window comes with it.
		expect(v.logs).toHaveLength(1);
		expect(v.status).toMatchObject({ sinceText: '44 days', nextText: '14 Dec' });
		expect(await db.query<LogRow>(LOGS_OF_SQL, [id, 8])).toHaveLength(2);
	});

	it('takes away a log and an alert without deleting them', async () => {
		const db = await openTestDb();
		const id = await addTracker(db, DEVICE, { title: 'Feeds', at: at(1) });
		const logId = await addLog(db, DEVICE, id, { start: at(28, '13:40') }, NOW);
		const alertId = await addAlert(db, DEVICE, id, { kind: 'after', minutes: 180 });
		let [v] = await load(db);
		expect(v.status).toMatchObject({ sinceText: '1h 30m', ofText: 'of 3h', nextText: '16:40' });

		await removeLog(db, DEVICE, logId, id);
		await removeAlert(db, DEVICE, alertId, id);
		[v] = await load(db);
		expect(v.logs).toEqual([]);
		expect(v.alerts).toEqual([]);
		const kept = await db.query<{ n: number }>('SELECT COUNT(*) AS n FROM tracker_logs');
		expect(kept[0].n).toBe(1);
	});

	it('puts the ones that need attention first, and the stopped ones last', async () => {
		const db = await openTestDb();
		const add = (title: string, days: number, last: number, order: number) =>
			addTracker(db, DEVICE, {
				title,
				alerts: [{ kind: 'after', minutes: days * 1440, atTime: '09:00' }],
				at: at(1, `0${order}:00`)
			}).then(async (id) => {
				await addLog(db, DEVICE, id, { start: at(last) }, at(last));
				return id;
			});
		const filter = await add('Water filter', 60, 2, 1);
		await add('Monstera', 7, 21, 2);
		await add('Ferns', 3, 24, 3);
		const stopped = await add('Old plant', 2, 10, 4);
		await updateTracker(db, DEVICE, stopped, { stopped: true });
		await addTracker(db, DEVICE, { title: 'No alert', at: at(1, '05:00') });

		const views = await load(db);
		expect(views.map((v) => v.row.title)).toEqual([
			'Ferns',
			'Monstera',
			'Water filter',
			'No alert',
			'Old plant'
		]);
		expect(summaryText(views)).toBe('4 trackers · 2 need you now · next alert 1 Jan');
		expect(views[2].row.id).toBe(filter);
	});
});
