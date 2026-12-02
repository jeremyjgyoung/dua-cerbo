// Trackers: things that are logged each time they happen, such as a nap or a watered plant.
// A tracker counts from the last time it was logged, not from the calendar, and its alerts
// say when it is time again. The functions in the first half are pure, so the rules are easy
// to test: when an alert is due, what a day's square shows, how long each wait was.

import type { Db } from '#lib/db/driver.js';
import { Tx, type Row } from '#lib/db/tx.js';
import {
	addDays,
	atOnDay,
	clockTime,
	dayOfMonth,
	dayRange,
	diffDays,
	monthShort,
	toDay,
	toMinutes,
	weekdayShort,
	type Day
} from '#lib/utils/dates.js';
import { newId } from '#lib/utils/ids.js';
import { count } from '#lib/utils/words.js';
import { TAGS_COL, splitWords, tagItem } from './refs';
import { DAY_MIN, MIN, MORNING, elapsedText, waitText, wholeDays } from './tracker-words';

export type LogKind = 'moment' | 'span' | 'amount';
export type AlertKind = 'after' | 'running' | 'at';

export interface TrackerRow {
	id: string;
	title: string;
	tags: string | null;
	log_kind: LogKind;
	unit: string | null;
	quiet_from: string | null;
	quiet_to: string | null;
	show_today: number;
	notify: number;
	snoozed_until: number | null;
	stopped_at: number | null;
	/** The word on its log button. Null: the plain words. */
	verb: string | null;
	created_at: number;
}

export interface LogRow {
	id: string;
	item_id: string;
	started_at: number;
	/** Null for a span that is running now. */
	ended_at: number | null;
	amount: number | null;
}

export interface AlertRow {
	id: string;
	item_id: string;
	kind: AlertKind;
	minutes: number | null;
	from_start: number;
	at_time: string | null;
	again_min: number | null;
	position: number;
}

export const TRACKER_TABLES = [
	'items',
	'trackers',
	'tracker_logs',
	'tracker_alerts',
	'item_tags',
	'tags'
] as const;

/** Every tracker of the space that is open, oldest first. */
export const TRACKERS_SQL = `
SELECT i.id, i.title, ${TAGS_COL} AS tags, t.log_kind, t.unit, t.quiet_from, t.quiet_to,
	t.show_today, t.notify, t.snoozed_until, t.stopped_at, t.verb, i.created_at
FROM items i JOIN trackers t ON t.item_id = i.id
WHERE i.deleted_at IS NULL
ORDER BY i.created_at, i.id`;

const LOG_COLS = `l.id, l.item_id, l.started_at, l.ended_at, l.amount`;

/**
 * The logs since a time, oldest first. With them comes the last log before that time of each
 * tracker: a filter that was changed 44 days ago still counts from that day.
 * The time is given twice.
 */
export const LOGS_SQL = `
SELECT ${LOG_COLS}
FROM tracker_logs l JOIN items i ON i.id = l.item_id
WHERE l.deleted_at IS NULL AND i.deleted_at IS NULL
	AND (l.started_at >= ? OR l.ended_at IS NULL OR l.id = (
		SELECT x.id FROM tracker_logs x
		WHERE x.item_id = l.item_id AND x.deleted_at IS NULL AND x.started_at < ?
		ORDER BY x.started_at DESC, x.id DESC LIMIT 1))
ORDER BY l.started_at, l.id`;

/** The newest logs of one tracker, newest first. */
export const LOGS_OF_SQL = `
SELECT ${LOG_COLS} FROM tracker_logs l
WHERE l.item_id = ? AND l.deleted_at IS NULL
ORDER BY l.started_at DESC, l.id DESC LIMIT ?`;

/** The span of one tracker that is running now, if one is. */
export const RUNNING_LOG_SQL = `
SELECT id, started_at FROM tracker_logs
WHERE item_id = ? AND ended_at IS NULL AND deleted_at IS NULL`;

export const ALERTS_SQL = `
SELECT a.id, a.item_id, a.kind, a.minutes, a.from_start, a.at_time, a.again_min, a.position
FROM tracker_alerts a JOIN items i ON i.id = a.item_id
WHERE a.deleted_at IS NULL AND i.deleted_at IS NULL
ORDER BY a.item_id, a.position, a.id`;

// ---- when an alert is due ----

/** True for an alert that waits a whole number of days. It counts days, not hours. */
export const inDays = (a: AlertRow | null): boolean =>
	!!a && a.kind === 'after' && wholeDays(a.minutes);

/** Where a wait is counted from: the end of the log, or its start when the alert says so. */
const waitBase = (log: LogRow, a: AlertRow | null): number =>
	a?.from_start ? log.started_at : (log.ended_at ?? log.started_at);

export interface Facts {
	/** The newest log that has ended. */
	last: LogRow | null;
	/** The span that is running. */
	running: LogRow | null;
	/** When the newest log of any kind started. */
	lastStart: number | null;
}

/** `logs` are the logs of one tracker, oldest first. */
export function factsOf(logs: readonly LogRow[]): Facts {
	let last: LogRow | null = null;
	let running: LogRow | null = null;
	let lastStart: number | null = null;
	for (const l of logs) {
		if (l.ended_at === null) running = l;
		else if (!last || l.ended_at >= (last.ended_at ?? 0)) last = l;
		if (lastStart === null || l.started_at > lastStart) lastStart = l.started_at;
	}
	return { last, running, lastStart };
}

/**
 * When an alert comes, before quiet hours and "later" are counted. Null while it has
 * nothing to count from: a tracker's first wait starts when it is logged the first time.
 */
export function alertDue(a: AlertRow, f: Facts, now: number): number | null {
	if (a.kind === 'running') {
		return f.running && a.minutes ? f.running.started_at + a.minutes * MIN : null;
	}
	if (a.kind === 'at') {
		if (!a.at_time) return null;
		const today = toDay(new Date(now));
		const logged = f.lastStart !== null && f.lastStart >= dayRange(today)[0];
		return atOnDay(logged ? addDays(today, 1) : today, a.at_time);
	}
	// 'after': nothing is due while a span runs. The wait starts again when it ends.
	if (f.running || !f.last || !a.minutes) return null;
	const base = waitBase(f.last, a);
	if (inDays(a)) {
		const day = addDays(toDay(new Date(base)), a.minutes / DAY_MIN);
		return a.at_time ? atOnDay(day, a.at_time) : dayRange(day)[0];
	}
	return base + a.minutes * MIN;
}

/** A time inside the quiet hours becomes the time they end. */
export function outOfQuiet(at: number, from: string | null, to: string | null): number {
	if (!from || !to || from === to) return at;
	const d = new Date(at);
	const min = d.getHours() * 60 + d.getMinutes();
	const f = toMinutes(from);
	const t = toMinutes(to);
	const inside = f < t ? min >= f && min < t : min >= f || min < t;
	if (!inside) return at;
	const day = toDay(d);
	const end = atOnDay(day, to);
	return end > at ? end : atOnDay(addDays(day, 1), to);
}

export interface Next {
	alert: AlertRow;
	/** When it first asks for attention, with quiet hours counted. */
	due: number;
	/** The same, moved by "later". */
	at: number;
}

type Quiet = Pick<TrackerRow, 'quiet_from' | 'quiet_to' | 'snoozed_until' | 'stopped_at'>;

/** The alert that comes first. A stopped tracker has none. */
export function nextAlert(
	t: Quiet,
	alerts: readonly AlertRow[],
	f: Facts,
	now: number
): Next | null {
	if (t.stopped_at) return null;
	let best: Next | null = null;
	for (const alert of alerts) {
		const raw = alertDue(alert, f, now);
		if (raw === null) continue;
		const due = outOfQuiet(raw, t.quiet_from, t.quiet_to);
		const at = t.snoozed_until && t.snoozed_until > due ? t.snoozed_until : due;
		if (!best || at < best.at) best = { alert, due, at };
	}
	return best;
}

export interface Status {
	running: boolean;
	/** Since the last log ended, or how long the running one has run. Null before the first log. */
	sinceMs: number | null;
	/** "4 days", "45m", "running 35m", "not logged yet" */
	sinceText: string;
	/** "of 3 days", or nothing when no alert measures the wait. */
	ofText: string;
	/** How full the bar is, 0 to 100. It is full when the alert comes. */
	percent: number;
	/** The wait is longer than the alert allows. */
	over: boolean;
	next: Next | null;
	/** An alert is asking for attention now. */
	due: boolean;
	/** "16:10", "today", "14 Dec", "1 day late". Empty with no alert. */
	nextText: string;
	late: boolean;
}

const days = (n: number) => count(n, 'day');

/** Measures a wait of `ms` against the minutes an alert allows: the words, the bar, and whether it is over. */
function against(out: Status, ms: number, limitMin: number): void {
	out.ofText = `of ${waitText(limitMin)}`;
	out.percent = Math.min(100, (ms / (limitMin * MIN)) * 100);
	out.over = ms > limitMin * MIN;
}

/** The first alert that measures the wait after the last time. The bar is drawn against it. */
export const waitAlert = (alerts: readonly AlertRow[]): AlertRow | null =>
	alerts.find((a) => a.kind === 'after' && !!a.minutes) ?? null;

export function statusOf(t: Quiet, alerts: readonly AlertRow[], f: Facts, now: number): Status {
	const today = toDay(new Date(now));
	const next = nextAlert(t, alerts, f, now);
	const out: Status = {
		running: !!f.running,
		sinceMs: null,
		sinceText: 'not logged yet',
		ofText: '',
		percent: 0,
		over: false,
		next,
		due: !!next && next.at <= now,
		nextText: '',
		late: false
	};

	if (f.running) {
		// The clock on screen can be a few seconds behind a log that was just written.
		out.sinceMs = Math.max(0, now - f.running.started_at);
		out.sinceText = `running ${elapsedText(out.sinceMs)}`;
		const limit = alerts.find((a) => a.kind === 'running' && !!a.minutes);
		if (limit) against(out, out.sinceMs, limit.minutes!);
	} else if (f.last) {
		const wait = waitAlert(alerts);
		const base = waitBase(f.last, wait);
		out.sinceMs = Math.max(0, now - base);
		const passed = Math.max(0, diffDays(today, toDay(new Date(base))));
		if (wait && inDays(wait)) {
			const n = wait.minutes! / DAY_MIN;
			out.sinceText = days(passed);
			out.ofText = `of ${days(n)}`;
			out.percent = Math.min(100, (passed / n) * 100);
			out.over = passed > n;
		} else if (wait) {
			out.sinceText = elapsedText(out.sinceMs);
			against(out, out.sinceMs, wait.minutes!);
		} else {
			out.sinceText = passed >= 2 ? days(passed) : elapsedText(out.sinceMs);
		}
	}

	if (next) {
		const ahead = diffDays(toDay(new Date(next.at)), today);
		if (inDays(next.alert)) {
			// Days are counted from the day it first came due, so "later" does not hide how late it is.
			const late = diffDays(today, toDay(new Date(next.due)));
			if (late > 0) {
				out.nextText = `${days(late)} late`;
				out.late = true;
			} else if (ahead <= 0) out.nextText = 'today';
			else if (ahead === 1) out.nextText = 'tomorrow';
			else
				out.nextText = `${dayOfMonth(toDay(new Date(next.at)))} ${monthShort(toDay(new Date(next.at)))}`;
		} else if (next.at <= now) {
			const lateMs = now - next.due;
			out.nextText = lateMs < MIN ? 'now' : `${elapsedText(lateMs)} late`;
			out.late = true;
		} else if (ahead === 0) out.nextText = clockTime(next.at);
		else {
			const day = toDay(new Date(next.at));
			out.nextText =
				ahead < 7
					? `${weekdayShort(day)} ${clockTime(next.at)}`
					: `${dayOfMonth(day)} ${monthShort(day)}`;
		}
	}
	return out;
}

// ---- what the screens show ----

export interface TrackerView {
	row: TrackerRow;
	tags: string[];
	/** Oldest first. */
	logs: LogRow[];
	alerts: AlertRow[];
	facts: Facts;
	status: Status;
}

/** Rows by the tracker they belong to, in the order they came. */
function byTracker<T extends { item_id: string }>(rows: readonly T[]): Map<string, T[]> {
	const out = new Map<string, T[]>();
	for (const r of rows) {
		const list = out.get(r.item_id);
		if (list) list.push(r);
		else out.set(r.item_id, [r]);
	}
	return out;
}

/**
 * Every tracker with its logs, its alerts and where it stands now.
 * The ones that need attention come first, the longest overdue on top. Then the ones whose
 * alert comes soonest, then the ones with no alert, then the ones that are stopped.
 */
export function trackerViews(
	rows: readonly TrackerRow[],
	logs: readonly LogRow[],
	alerts: readonly AlertRow[],
	now: number
): TrackerView[] {
	const logsOf = byTracker(logs);
	const alertsOf = byTracker(alerts);

	const views = rows.map((row): TrackerView => {
		const mine = logsOf.get(row.id) ?? [];
		const rules = alertsOf.get(row.id) ?? [];
		const facts = factsOf(mine);
		return {
			row,
			tags: splitWords(row.tags),
			logs: mine,
			alerts: rules,
			facts,
			status: statusOf(row, rules, facts, now)
		};
	});
	const rank = (v: TrackerView) =>
		v.row.stopped_at ? 3 : v.status.due ? 0 : v.status.next ? 1 : 2;
	return views.sort(
		(a, b) =>
			rank(a) - rank(b) ||
			(a.status.due ? a.status.next!.due - b.status.next!.due : 0) ||
			(a.status.next?.at ?? 0) - (b.status.next?.at ?? 0) ||
			a.row.created_at - b.row.created_at
	);
}

/** The line of facts at the top of the Custom screen: "5 trackers · 2 need you now · next alert 16:10". */
export function summaryText(views: readonly TrackerView[]): string {
	const live = views.filter((v) => !v.row.stopped_at);
	const due = live.filter((v) => v.status.due).length;
	const next = live.find((v) => v.status.next && !v.status.due);
	return [
		count(live.length, 'tracker'),
		due ? `${due} need${due === 1 ? 's' : ''} you now` : 'none needs you now',
		next ? `next alert ${next.status.nextText}` : ''
	]
		.filter(Boolean)
		.join(' · ');
}

export type CellState = 'logged' | 'late' | 'none' | 'later';

/**
 * One square for each day from `from` to `to`. A day is 'logged' when something was logged
 * on it, and 'late' when it ended (or stands now) with the wait longer than the alert allows.
 */
export function dayCells(
	logs: readonly LogRow[],
	wait: AlertRow | null,
	from: Day,
	to: Day,
	now: number
): { day: Day; state: CellState }[] {
	const today = toDay(new Date(now));
	const logged = new Set(logs.map((l) => toDay(new Date(l.started_at))));
	const out: { day: Day; state: CellState }[] = [];
	for (let day = from; day <= to; day = addDays(day, 1)) {
		let state: CellState = 'none';
		if (day > today) state = 'later';
		else if (logged.has(day)) state = 'logged';
		else if (wait?.minutes) {
			const [start, end] = dayRange(day);
			// The newest log before this day. A span that still runs is not a wait.
			let before: LogRow | null = null;
			for (const l of logs) if (l.started_at < start) before = l;
			if (before && before.ended_at !== null) {
				const base = waitBase(before, wait);
				state = inDays(wait)
					? diffDays(day, toDay(new Date(base))) > wait.minutes / DAY_MIN
						? 'late'
						: 'none'
					: Math.min(end, now) - base > wait.minutes * MIN
						? 'late'
						: 'none';
			}
		}
		out.push({ day, state });
	}
	return out;
}

export interface Wait {
	/** When the wait ended: the time of the log after it. Null for the wait that is still going. */
	at: number | null;
	ms: number;
	/** The wait in calendar days. */
	days: number;
	/** How much longer than the alert allows, in days for an alert in days and in minutes otherwise. */
	late: number;
}

/**
 * The waits between one log and the next, newest first, with the wait that is going now on top.
 * `logs` are the newest logs of one tracker, in any order.
 */
export function waitsOf(logs: readonly LogRow[], wait: AlertRow | null, now: number): Wait[] {
	const sorted = [...logs].sort((a, b) => a.started_at - b.started_at);
	const lateOf = (ms: number, n: number): number => {
		if (!wait?.minutes) return 0;
		return inDays(wait)
			? Math.max(0, n - wait.minutes / DAY_MIN)
			: Math.max(0, Math.floor(ms / MIN) - wait.minutes);
	};
	const between = (from: number, to: number, at: number | null): Wait => {
		const ms = Math.max(0, to - from);
		const n = diffDays(toDay(new Date(to)), toDay(new Date(from)));
		return { at, ms, days: n, late: lateOf(ms, n) };
	};
	const out: Wait[] = [];
	for (let i = 1; i < sorted.length; i++) {
		const prev = sorted[i - 1];
		if (prev.ended_at === null) continue;
		out.push(between(prev.ended_at, sorted[i].started_at, sorted[i].started_at));
	}
	const newest = sorted[sorted.length - 1];
	if (newest && newest.ended_at !== null) out.push(between(newest.ended_at, now, null));
	return out.reverse();
}

/** The wait in the middle of the ones that have ended: the usual one. Null with none. */
export function usualWait(waits: readonly Wait[]): Wait | null {
	const ended = waits.filter((w) => w.at !== null).sort((a, b) => a.ms - b.ms);
	return ended.length ? ended[Math.floor((ended.length - 1) / 2)] : null;
}

export interface Block {
	/** Where it starts and how wide it is, in percent of the strip. */
	left: number;
	width: number;
	running: boolean;
}

/**
 * The spans of one day on a strip from `fromHour` to `toHour`, and how long they were in all.
 * A span belongs to the day it started on.
 */
export function dayBlocks(
	logs: readonly LogRow[],
	day: Day,
	fromHour: number,
	toHour: number,
	now: number
): { blocks: Block[]; ms: number; count: number } {
	const [dayStart, dayEnd] = dayRange(day);
	const a = dayStart + fromHour * 60 * MIN;
	const b = dayStart + toHour * 60 * MIN;
	const blocks: Block[] = [];
	let ms = 0;
	let count = 0;
	for (const l of logs) {
		if (l.started_at < dayStart || l.started_at >= dayEnd) continue;
		const end = l.ended_at ?? now;
		ms += Math.max(0, end - l.started_at);
		count++;
		const left = Math.max(a, l.started_at);
		const right = Math.min(b, end);
		if (right <= left) continue;
		blocks.push({
			left: ((left - a) / (b - a)) * 100,
			width: ((right - left) / (b - a)) * 100,
			running: l.ended_at === null
		});
	}
	return { blocks, ms, count };
}

/** Where a time of the day is on the strip, in percent. Null when it is outside the strip. */
export function stripPlace(at: number, day: Day, fromHour: number, toHour: number): number | null {
	const start = dayRange(day)[0] + fromHour * 60 * MIN;
	const p = ((at - start) / ((toHour - fromHour) * 60 * MIN)) * 100;
	return p >= 0 && p <= 100 ? p : null;
}

/** What the one button of a tracker says. A span starts, and while it runs it ends. */
export function logVerb(v: TrackerView): string {
	return buttonWord(v.row.log_kind, v.row.verb, v.status.running);
}

/**
 * The word on a log button. A tracker can have its own, such as "Watered".
 * For a span the word is for starting it: "Start nap" becomes "End nap" while one runs.
 * An amount needs its number first, so its button in a list always asks for it.
 */
export function buttonWord(kind: LogKind, verb: string | null, running: boolean): string {
	const own = verb?.trim() || null;
	if (kind === 'amount') return 'Add amount';
	if (kind !== 'span') return own ?? 'Log it';
	if (!running) return own ?? 'Start';
	const what = own ? /^start\s+(.+)$/i.exec(own) : null;
	return what ? `End ${what[1]}` : 'End it';
}

/** A button word as it is stored: trimmed, not longer than a button can hold, or null for none. */
export const cleanVerb = (text: string | null | undefined): string | null =>
	text?.trim().slice(0, 24).trim() || null;

/** When "later" asks again: tomorrow at the alert's time for a wait in days, in 15 minutes otherwise. */
export function laterTime(next: Next, now: number): number {
	return inDays(next.alert)
		? atOnDay(addDays(toDay(new Date(now)), 1), next.alert.at_time ?? MORNING)
		: now + 15 * MIN;
}

/** What an alert says, for the notification and for the line on Today. */
export function alertMessage(v: TrackerView): string {
	const s = v.status;
	if (!s.next) return '';
	if (s.next.alert.kind === 'running') return `It has run for ${elapsedText(s.sinceMs ?? 0)}.`;
	if (s.next.alert.kind === 'at') return 'Not logged yet today.';
	return `${s.sinceText} since the last time. It is time again.`;
}

/** The short line under a tracker's name: "every 3 days", "1h 45m after it ends", "no alert". */
export function planText(kind: LogKind, alerts: readonly AlertRow[]): string {
	const wait = waitAlert(alerts);
	if (wait) {
		if (inDays(wait)) return `every ${waitText(wait.minutes!).replace(/^1 /, '')}`;
		const from = kind === 'span' ? (wait.from_start ? 'it starts' : 'it ends') : 'the last one';
		return `${waitText(wait.minutes!)} after ${from}`;
	}
	const daily = alerts.find((a) => a.kind === 'at' && a.at_time);
	return daily ? `every day at ${daily.at_time}` : 'no alert';
}

/** An alert as a sentence: "7 days after the last time, at 09:00". */
export function alertText(a: AlertRow, kind: LogKind): string {
	if (a.kind === 'running') return `While it runs longer than ${waitText(a.minutes ?? 0)}`;
	if (a.kind === 'at') return `At ${a.at_time} on a day with no log`;
	const from = kind === 'span' ? (a.from_start ? 'it starts' : 'it ends') : 'the last time';
	const at = inDays(a) && a.at_time ? `, at ${a.at_time}` : '';
	return `${waitText(a.minutes ?? 0)} after ${from}${at}`;
}

// ---- writing ----

export interface NewAlert {
	kind: AlertKind;
	minutes?: number | null;
	fromStart?: boolean;
	atTime?: string | null;
	againMin?: number | null;
}

export interface NewTracker {
	title: string;
	logKind?: LogKind;
	unit?: string | null;
	/** The word on its log button, such as "Watered". */
	verb?: string | null;
	tags?: string[];
	alerts?: NewAlert[];
	quietFrom?: string | null;
	quietTo?: string | null;
	/** When it was made. Defaults to now; the sample data sets the past. */
	at?: number;
}

/**
 * An alert so long after the last time. A wait in whole days comes at a time of day, in the
 * morning unless one is given, not at midnight. A shorter wait has no time of day.
 */
export const afterAlert = (minutes: number, atTime?: string | null): NewAlert => ({
	kind: 'after',
	minutes,
	atTime: wholeDays(minutes) ? atTime || MORNING : null
});

const alertRow = (itemId: string, a: NewAlert, position: number, at: number): Row => ({
	id: newId(at),
	item_id: itemId,
	kind: a.kind,
	minutes: a.minutes ?? null,
	from_start: a.fromStart ? 1 : 0,
	at_time: a.atTime ?? null,
	again_min: a.againMin ?? null,
	position
});

export async function addTracker(db: Db, deviceId: string, t: NewTracker): Promise<string> {
	const at = t.at ?? Date.now();
	const tx = new Tx(deviceId, at);
	const id = newId(at);
	tx.insert(
		'items',
		{ id, kind: 'tracker', title: t.title.trim(), body: '', created_at: at, updated_at: at },
		id
	);
	tx.insert(
		'trackers',
		{
			item_id: id,
			log_kind: t.logKind ?? 'moment',
			unit: t.unit?.trim() || null,
			verb: cleanVerb(t.verb),
			quiet_from: t.quietFrom ?? null,
			quiet_to: t.quietTo ?? null
		},
		id
	);
	(t.alerts ?? []).forEach((a, i) => tx.insert('tracker_alerts', alertRow(id, a, i + 1, at), id));
	await tagItem(db, tx, id, t.tags ?? []);
	await tx.commit(db);
	return id;
}

export interface TrackerPatch {
	logKind?: LogKind;
	unit?: string | null;
	/** The word on its log button. An empty one brings the plain words back. */
	verb?: string | null;
	quietFrom?: string | null;
	quietTo?: string | null;
	showToday?: boolean;
	notify?: boolean;
	/** "Later": no alert before this time. Null takes it back. */
	snoozedUntil?: number | null;
	/** True stops the tracker: it is kept and alerts no more. False starts it again. */
	stopped?: boolean;
}

export async function updateTracker(
	db: Db,
	deviceId: string,
	id: string,
	patch: TrackerPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const row: Row = {};
	if (patch.logKind !== undefined) row.log_kind = patch.logKind;
	if (patch.unit !== undefined) row.unit = patch.unit?.trim() || null;
	if (patch.verb !== undefined) row.verb = cleanVerb(patch.verb);
	if (patch.quietFrom !== undefined) row.quiet_from = patch.quietFrom || null;
	if (patch.quietTo !== undefined) row.quiet_to = patch.quietTo || null;
	if (patch.showToday !== undefined) row.show_today = patch.showToday ? 1 : 0;
	if (patch.notify !== undefined) row.notify = patch.notify ? 1 : 0;
	if (patch.snoozedUntil !== undefined) row.snoozed_until = patch.snoozedUntil;
	if (patch.stopped !== undefined) row.stopped_at = patch.stopped ? tx.at : null;
	tx.update('trackers', { item_id: id }, row, id);
	if (tx.stmts.length === 0) return;
	await tx.commit(db);
}

export interface NewLog {
	/** When it happened, or when the span started. Defaults to now. */
	start?: number;
	/** When the span ended. Null: it is running now. Left out: the same as the start. */
	end?: number | null;
	amount?: number | null;
}

/** Writes down one time. A log also takes back "later": the wait starts again. */
export async function addLog(
	db: Db,
	deviceId: string,
	itemId: string,
	log: NewLog = {},
	now: number = Date.now()
): Promise<string> {
	const tx = new Tx(deviceId, now);
	const start = log.start ?? now;
	const id = newId(start);
	tx.insert(
		'tracker_logs',
		{
			id,
			item_id: itemId,
			started_at: start,
			ended_at: log.end === undefined ? start : log.end,
			amount: log.amount ?? null
		},
		itemId
	);
	tx.raw(
		'UPDATE trackers SET snoozed_until = NULL WHERE item_id = ? AND snoozed_until IS NOT NULL',
		[itemId],
		['trackers']
	);
	await tx.commit(db);
	return id;
}

export type Logged = 'logged' | 'started' | 'ended';

/**
 * What the one button of a tracker does. A moment or an amount is logged now.
 * A span starts, and if one is running it ends.
 */
export async function logNow(
	db: Db,
	deviceId: string,
	itemId: string,
	amount: number | null = null,
	now: number = Date.now()
): Promise<Logged> {
	const rows = await db.query<{ log_kind: LogKind }>(
		'SELECT log_kind FROM trackers WHERE item_id = ?',
		[itemId]
	);
	if (rows[0]?.log_kind !== 'span') {
		await addLog(db, deviceId, itemId, { amount }, now);
		return 'logged';
	}
	const running = await db.query<{ id: string; started_at: number }>(RUNNING_LOG_SQL, [itemId]);
	if (running.length === 0) {
		await addLog(db, deviceId, itemId, { end: null }, now);
		return 'started';
	}
	const tx = new Tx(deviceId, now);
	for (const r of running) {
		tx.update(
			'tracker_logs',
			{ id: r.id },
			{ ended_at: Math.max(now, r.started_at) },
			itemId,
			r.id
		);
	}
	await tx.commit(db);
	return 'ended';
}

export interface LogPatch {
	start?: number;
	end?: number | null;
	amount?: number | null;
}

export async function updateLog(
	db: Db,
	deviceId: string,
	logId: string,
	itemId: string,
	patch: LogPatch
): Promise<void> {
	const tx = new Tx(deviceId);
	const row: Row = {};
	if (patch.start !== undefined) row.started_at = patch.start;
	if (patch.end !== undefined) row.ended_at = patch.end;
	if (patch.amount !== undefined) row.amount = patch.amount;
	tx.update('tracker_logs', { id: logId }, row, itemId, logId);
	if (tx.stmts.length === 0) return;
	await tx.commit(db);
}

export async function removeLog(
	db: Db,
	deviceId: string,
	logId: string,
	itemId: string
): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('tracker_logs', { id: logId }, { deleted_at: tx.at }, itemId, logId);
	await tx.commit(db);
}

export async function addAlert(
	db: Db,
	deviceId: string,
	itemId: string,
	alert: NewAlert
): Promise<string> {
	const rows = await db.query<{ p: number | null }>(
		'SELECT MAX(position) AS p FROM tracker_alerts WHERE item_id = ?',
		[itemId]
	);
	const tx = new Tx(deviceId);
	const row = alertRow(itemId, alert, (rows[0]?.p ?? 0) + 1, tx.at);
	tx.insert('tracker_alerts', row, itemId);
	await tx.commit(db);
	return row.id as string;
}

export async function updateAlert(
	db: Db,
	deviceId: string,
	alertId: string,
	itemId: string,
	patch: NewAlert | Omit<NewAlert, 'kind'>
): Promise<void> {
	const tx = new Tx(deviceId);
	const row: Row = {};
	if (patch.minutes !== undefined) row.minutes = patch.minutes;
	if (patch.fromStart !== undefined) row.from_start = patch.fromStart ? 1 : 0;
	if (patch.atTime !== undefined) row.at_time = patch.atTime;
	if (patch.againMin !== undefined) row.again_min = patch.againMin;
	tx.update('tracker_alerts', { id: alertId }, row, itemId, alertId);
	if (tx.stmts.length === 0) return;
	await tx.commit(db);
}

export async function removeAlert(
	db: Db,
	deviceId: string,
	alertId: string,
	itemId: string
): Promise<void> {
	const tx = new Tx(deviceId);
	tx.update('tracker_alerts', { id: alertId }, { deleted_at: tx.at }, itemId, alertId);
	await tx.commit(db);
}
