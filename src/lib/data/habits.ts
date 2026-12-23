// Habits. A habit is a to-do that repeats. Each due day ends as done, skipped or missed.
// A skipped day keeps a streak. A missed day ends it.
// The functions in the first half are pure, so the rules are easy to test.

import type { Db } from '#lib/db/driver.js';
import { Tx } from '#lib/db/tx.js';
import { addDays, diffDays, isoWeekday, type Day } from '#lib/utils/dates.js';

export type DayState = 'done' | 'skipped' | 'missed' | 'open' | 'notdue' | 'later';
export type Record = 'done' | 'skipped' | 'open';

const NAMES = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const SHORT = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];

/** The weekdays (1 is Monday) of a 'weekly:1,3,5' rule. */
export function weeklyDays(repeat: string): number[] {
	return repeat.startsWith('weekly:') ? repeat.slice(7).split(',').map(Number) : [];
}

/** A rule a habit had before, and the last day it was in force. */
export interface EarlierRule {
	until: Day;
	repeat: string;
}

/** The earlier rules of a habit as they are stored: JSON, the oldest first. */
export function readEarlier(json: string | null | undefined): EarlierRule[] {
	if (!json) return [];
	try {
		const list = JSON.parse(json) as EarlierRule[];
		return Array.isArray(list) ? list.filter((r) => r && r.until && r.repeat) : [];
	} catch {
		return [];
	}
}

/** The rule that was in force on a day: an earlier one up to its last day, else the rule of now. */
export function ruleOn(repeat: string, day: Day, before: readonly EarlierRule[] = []): string {
	for (const b of before) if (day <= b.until) return b.repeat;
	return repeat;
}

/**
 * Is the habit due on this day? It is never due before its first day.
 * A day before the rule was changed is judged by the rule it had then.
 */
export function isDue(
	repeat: string,
	day: Day,
	start: Day,
	before: readonly EarlierRule[] = []
): boolean {
	if (day < start) return false;
	const rule = ruleOn(repeat, day, before);
	if (rule === 'daily') return true;
	if (rule === 'weekdays') return isoWeekday(day) <= 5;
	return weeklyDays(rule).includes(isoWeekday(day));
}

/** A rule from the weekdays it is due on (1 is Monday), in its shortest form. Null for no days. */
export function repeatFromDays(days: readonly number[]): string | null {
	const set = [...new Set(days)].filter((d) => d >= 1 && d <= 7).sort((a, b) => a - b);
	if (set.length === 0) return null;
	if (set.length === 7) return 'daily';
	if (set.join(',') === '1,2,3,4,5') return 'weekdays';
	return `weekly:${set.join(',')}`;
}

/** The weekdays a rule is due on (1 is Monday). */
export function daysOfRepeat(repeat: string): number[] {
	if (repeat === 'daily') return [1, 2, 3, 4, 5, 6, 7];
	if (repeat === 'weekdays') return [1, 2, 3, 4, 5];
	return weeklyDays(repeat);
}

/**
 * Reads the words the bar accepts ('every day', 'daily', 'weekdays', 'weekly',
 * 'every week', 'every fri') into a rule. 'weekly' means the weekday of `today`.
 */
export function repeatFromWords(words: string, today: Day): string | null {
	const w = words.trim().toLowerCase().replace(/\s+/g, ' ');
	if (w === 'daily' || w === 'every day' || w === 'everyday') return 'daily';
	if (w === 'weekdays' || w === 'every weekday') return 'weekdays';
	if (w === 'weekly' || w === 'every week') return `weekly:${isoWeekday(today)}`;
	const m = /^every (mon|tue|wed|thu|fri|sat|sun)/.exec(w);
	if (m) return `weekly:${SHORT.indexOf(m[1]) + 1}`;
	return null;
}

/** 'every day', 'weekdays', 'every Friday', 'Tue, Thu, Sat'. */
export function repeatText(repeat: string): string {
	if (repeat === 'daily') return 'every day';
	if (repeat === 'weekdays') return 'weekdays';
	const days = weeklyDays(repeat);
	if (days.length === 1) return `every ${NAMES[days[0] - 1]}`;
	return days.map((d) => NAMES[d - 1].slice(0, 3)).join(', ');
}

/** What a streak is counted in. */
export function streakUnit(repeat: string): 'day' | 'week' | 'time' {
	if (repeat === 'daily') return 'day';
	return weeklyDays(repeat).length === 1 ? 'week' : 'time';
}

export function stateOf(
	repeat: string,
	start: Day,
	day: Day,
	record: Record | undefined,
	today: Day,
	before: readonly EarlierRule[] = []
): DayState {
	if (day > today) return 'later';
	if (!isDue(repeat, day, start, before)) return 'notdue';
	if (record === 'done') return 'done';
	if (record === 'skipped') return 'skipped';
	return day === today ? 'open' : 'missed';
}

/** The state of each day from `from` to `to`, both included. */
export function dayStates(
	repeat: string,
	start: Day,
	from: Day,
	to: Day,
	records: ReadonlyMap<Day, Record>,
	today: Day,
	before: readonly EarlierRule[] = []
): { day: Day; state: DayState }[] {
	const out: { day: Day; state: DayState }[] = [];
	const n = diffDays(to, from);
	for (let i = 0; i <= n; i++) {
		const day = addDays(from, i);
		out.push({ day, state: stateOf(repeat, start, day, records.get(day), today, before) });
	}
	return out;
}

/** Done days in a row, counted back from the newest day. Skips and days not due do not break it. */
export function streak(states: readonly DayState[]): number {
	let n = 0;
	for (let i = states.length - 1; i >= 0; i--) {
		const s = states[i];
		if (s === 'done') n++;
		else if (s === 'missed') break;
	}
	return n;
}

/** The longest run of done days anywhere in the list. */
export function longestStreak(states: readonly DayState[]): number {
	let best = 0;
	let run = 0;
	for (const s of states) {
		if (s === 'done') {
			run++;
			if (run > best) best = run;
		} else if (s === 'missed') run = 0;
	}
	return best;
}

/** Done days and due days that are settled (done or missed). Skips are left out. */
export function tally(states: readonly DayState[]): { done: number; due: number } {
	let done = 0;
	let missed = 0;
	for (const s of states) {
		if (s === 'done') done++;
		else if (s === 'missed') missed++;
	}
	return { done, due: done + missed };
}

export function percent(done: number, due: number): string {
	return due === 0 ? 'n/a' : `${Math.round((done / due) * 100)}%`;
}

export function streakText(n: number, unit: 'day' | 'week' | 'time'): string {
	return `${n} ${unit}${n === 1 ? '' : 's'}`;
}

// ---- reading and writing ----

export interface HabitDayRow {
	item_id: string;
	day: Day;
	state: Record;
	at: number;
}

export const HABIT_DAYS_SQL = `SELECT item_id, day, state, at FROM habit_days WHERE day >= ? ORDER BY day`;

export function recordsByHabit(rows: readonly HabitDayRow[]): Map<string, Map<Day, Record>> {
	const out = new Map<string, Map<Day, Record>>();
	for (const r of rows) {
		let m = out.get(r.item_id);
		if (!m) out.set(r.item_id, (m = new Map<Day, Record>()));
		m.set(r.day, r.state);
	}
	return out;
}

/** Marks a habit's day as done or skipped, or takes the mark back with 'open'. */
export async function setHabitDay(
	db: Db,
	deviceId: string,
	itemId: string,
	day: Day,
	state: Record,
	at: number = Date.now()
): Promise<void> {
	const tx = new Tx(deviceId, at);
	tx.upsert('habit_days', { item_id: itemId, day }, { state, at }, itemId);
	await tx.commit(db);
}

/**
 * Gives a habit another repeat rule, from `today` on. The days before today keep the rule
 * they had: the rule of until now is put away with yesterday as its last day.
 * Returns false, and changes nothing, when it is no habit or the rule is the one it has.
 */
export async function changeRepeat(
	db: Db,
	deviceId: string,
	itemId: string,
	repeat: string,
	today: Day
): Promise<boolean> {
	const rows = await db.query<{ repeat: string | null; repeat_before: string | null }>(
		'SELECT repeat, repeat_before FROM todos WHERE item_id = ?',
		[itemId]
	);
	const was = rows[0];
	if (!was?.repeat || was.repeat === repeat) return false;
	const yesterday = addDays(today, -1);
	// A rule that was set today was in force on no day yet, so it leaves no trace.
	const before = readEarlier(was.repeat_before).filter((r) => r.until < yesterday);
	const last = readEarlier(was.repeat_before).find((r) => r.until === yesterday);
	before.push(last ?? { until: yesterday, repeat: was.repeat });
	const tx = new Tx(deviceId);
	tx.update(
		'todos',
		{ item_id: itemId },
		{ repeat, repeat_before: JSON.stringify(before) },
		itemId
	);
	await tx.commit(db);
	return true;
}
