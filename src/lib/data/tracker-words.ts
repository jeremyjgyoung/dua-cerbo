// The words of a tracker: lengths of time as text, and what the bar reads after "/track" and "/log".
// Every function here is pure: text in, meaning out.

import { addDays, atOnDay, type Day } from '#lib/utils/dates.js';
import { count } from '#lib/utils/words.js';
import type { LogKind } from './trackers';

/** One minute, in milliseconds. */
export const MIN = 60_000;
/** One day, in minutes. */
export const DAY_MIN = 1440;

/** The time of day an alert comes when none was given: in the morning. */
export const MORNING = '09:00';

/** True for a wait of a whole number of days. It is counted in days, not in hours. */
export const wholeDays = (min: number | null | undefined): boolean => !!min && min % DAY_MIN === 0;

/** What one log of a tracker can be, with the words the screens use for it. */
export const LOG_KINDS: { id: LogKind; label: string }[] = [
	{ id: 'moment', label: 'The moment' },
	{ id: 'span', label: 'From start to end' },
	{ id: 'amount', label: 'An amount' }
];

const WAIT_PART =
	/(\d+(?:[.,]\d+)?)\s*(weeks?|wks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m)(?![a-z])/gi;
const WAIT_WORDS: Record<string, number> = {
	day: DAY_MIN,
	week: 7 * DAY_MIN,
	hour: 60,
	'other day': 2 * DAY_MIN
};

const unitMin = (unit: string): number => {
	const u = unit[0].toLowerCase();
	return u === 'w' ? 7 * DAY_MIN : u === 'd' ? DAY_MIN : u === 'h' ? 60 : 1;
};

/**
 * Reads "7 days", "1h 45m", "90 min", "2 weeks" or "every 3 days" into minutes.
 * Returns null for text that is not a length of time.
 */
export function parseWait(text: string): number | null {
	const t = text
		.toLowerCase()
		.replace(/\b(every|after|and|the last (time|one))\b|,/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	if (!t) return null;
	if (t in WAIT_WORDS) return WAIT_WORDS[t];
	let total = 0;
	const left = t.replace(WAIT_PART, (_, n: string, unit: string) => {
		total += Number(n.replace(',', '.')) * unitMin(unit);
		return ' ';
	});
	if (left.trim() !== '') return null;
	const min = Math.round(total);
	return min > 0 ? min : null;
}

/** 105 to "1h 45m", 4320 to "3 days", 1500 to "1d 1h". */
export function waitText(min: number): string {
	if (wholeDays(min)) return count(min / DAY_MIN, 'day');
	const d = Math.floor(min / DAY_MIN);
	const h = Math.floor((min % DAY_MIN) / 60);
	const m = min % 60;
	return [d ? `${d}d` : '', h ? `${h}h` : '', m ? `${m}m` : ''].filter(Boolean).join(' ') || '0m';
}

/** How long something has gone on: "45m", "1h 30m", and from a day on "2d 3h". */
export function elapsedText(ms: number): string {
	const min = Math.max(0, Math.floor(ms / MIN));
	return waitText(min >= DAY_MIN ? min - (min % 60) || DAY_MIN : min);
}

/** An amount as it was typed, with a point or a comma: "8", "8,5". Null for text that is no number. */
export function readAmount(text: string): number | null {
	const t = text.trim().replace(',', '.');
	if (t === '') return null;
	const n = Number(t);
	return Number.isNaN(n) ? null : n;
}

/** "8", "8.5": an amount without a trail of zeros. */
export function amountText(n: number, unit: string | null): string {
	const text = String(Math.round(n * 100) / 100);
	return unit ? `${text} ${unit}` : text;
}

// ---- "/track water the monstera every 7 days at 09:00" ----

export interface TrackAsk {
	title: string;
	/** The wait after the last time, in minutes. Null: no alert. */
	waitMin: number | null;
	/** For a wait of whole days: the time of day the alert comes. */
	atTime: string | null;
	/** The words that were read as the wait, for the preview. */
	waitWords: string | null;
}

const TRACK_WAIT =
	/(?:^|\s)(?:every|after)\s+((?:(?:\d+(?:[.,]\d+)?\s*)?(?:weeks?|wks?|w|days?|d|hours?|hrs?|h|minutes?|mins?|m)(?![a-z])(?:\s*and)?\s*)+|other day)/i;
const TRACK_AT = /(?:^|\s)at\s+([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/i;

export function parseTrack(text: string): TrackAsk {
	let rest = ' ' + text;
	let waitMin: number | null = null;
	let waitWords: string | null = null;
	const w = TRACK_WAIT.exec(rest);
	if (w) {
		const min = parseWait(w[1]);
		if (min !== null) {
			waitMin = min;
			waitWords = w[0].trim().toLowerCase();
			rest = rest.slice(0, w.index) + ' ' + rest.slice(w.index + w[0].length);
		}
	}
	let atTime: string | null = null;
	const a = TRACK_AT.exec(rest);
	if (a && waitMin !== null) {
		atTime = `${a[1].padStart(2, '0')}:${a[2]}`;
		rest = rest.slice(0, a.index) + ' ' + rest.slice(a.index + a[0].length);
	}
	return { title: rest.replace(/\s+/g, ' ').trim(), waitMin, atTime, waitWords };
}

// ---- "/log nap 12:50 to 14:25", "/log watered the ferns", "/log water 250 ml" ----

export interface LogAsk {
	/** The words that name the tracker. */
	query: string;
	/** A time that was typed. Without one the log is for now. */
	start: number | null;
	/** The second time of "12:50 to 14:25". */
	end: number | null;
	amount: number | null;
}

const SPAN =
	/(?:^|\s)([01]?\d|2[0-3]):([0-5]\d)\s*(?:to|-|–|until|till)\s*([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/i;
const ONE_TIME = /(?:^|\s)(?:at\s+)?([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/i;
const AMOUNT = /(?:^|\s)(\d+(?:[.,]\d+)?)(?=\s|[a-z]|$)/i;

const timeOn = (day: Day, h: string, m: string): number => atOnDay(day, `${h}:${m}`);

/**
 * A time that was typed is a time of today. One that has not come yet today was yesterday:
 * nothing can be logged before it happens.
 */
export function parseLog(text: string, today: Day, now: number): LogAsk {
	let rest = ' ' + text;
	let start: number | null = null;
	let end: number | null = null;
	const span = SPAN.exec(rest);
	if (span) {
		end = timeOn(today, span[3], span[4]);
		if (end > now) end = timeOn(addDays(today, -1), span[3], span[4]);
		start = timeOn(today, span[1], span[2]);
		while (start > end) start -= 24 * 60 * MIN;
		rest = rest.slice(0, span.index) + ' ' + rest.slice(span.index + span[0].length);
	} else {
		const one = ONE_TIME.exec(rest);
		if (one) {
			start = timeOn(today, one[1], one[2]);
			if (start > now) start = timeOn(addDays(today, -1), one[1], one[2]);
			rest = rest.slice(0, one.index) + ' ' + rest.slice(one.index + one[0].length);
		}
	}
	let amount: number | null = null;
	const n = AMOUNT.exec(rest);
	if (n) amount = readAmount(n[1]);
	return { query: rest.replace(/\s+/g, ' ').trim().toLowerCase(), start, end, amount };
}

const SMALL_WORDS = new Set(['the', 'a', 'an', 'my', 'i', 'to', 'of', 'for', 'at', 'on', 'and']);

/** "watered" and "waters" are the word "water". Rough, and enough to match a name. */
function stem(word: string): string {
	return word.replace(/(ing|ed|es|s)$/, '') || word;
}

function stems(text: string): string[] {
	return (text.toLowerCase().match(/\p{L}+/gu) ?? []).filter((w) => !SMALL_WORDS.has(w)).map(stem);
}

const alike = (a: string, b: string): boolean =>
	a === b || (a.length >= 3 && b.startsWith(a)) || (b.length >= 3 && a.startsWith(b));

/**
 * The tracker that typed words point at: the one whose name shares the most words with them.
 * "watered the ferns" finds "Water the ferns". Two with the same count: the first in the list.
 */
export function matchTracker<T extends { title: string }>(
	query: string,
	trackers: readonly T[]
): T | null {
	const asked = stems(query);
	if (asked.length === 0) return null;
	let best: T | null = null;
	let bestScore = 0;
	for (const t of trackers) {
		const name = stems(t.title);
		const hits = asked.filter((q) => name.some((n) => alike(q, n))).length;
		// A name that the words cover completely is a better match than a longer name.
		const score = hits * 10 + (hits === name.length ? 1 : 0);
		if (hits > 0 && score > bestScore) {
			best = t;
			bestScore = score;
		}
	}
	return best;
}

// ---- starting points for a new tracker ----

export interface Template {
	id: string;
	label: string;
	/** The name a new tracker gets when none was typed yet. */
	name: string;
	/** The word on its log button. For a span it is the word for starting it. */
	verb: string;
	logKind: LogKind;
	/** The first alert: so long after the last time. */
	waitMin: number | null;
	atTime: string | null;
	/** Notify again this often until it is logged. */
	againMin: number | null;
	/** For a span: alert while it runs longer than this. */
	runningMin: number | null;
	/** An alert at a time of day, on a day with no log yet. */
	dailyAt: string | null;
}

export const TEMPLATES: Template[] = [
	{
		id: 'naps',
		name: 'Naps',
		verb: 'Start nap',
		label: 'Naps',
		logKind: 'span',
		waitMin: 105,
		atTime: null,
		againMin: 15,
		runningMin: 120,
		dailyAt: null
	},
	{
		id: 'feeds',
		name: 'Feeds',
		verb: 'Fed',
		label: 'Feeds',
		logKind: 'moment',
		waitMin: 180,
		atTime: null,
		againMin: null,
		runningMin: null,
		dailyAt: null
	},
	{
		id: 'watering',
		name: 'Water the plants',
		verb: 'Watered',
		label: 'Watering',
		logKind: 'moment',
		waitMin: 7 * DAY_MIN,
		atTime: '09:00',
		againMin: null,
		runningMin: null,
		dailyAt: null
	},
	{
		id: 'medicine',
		name: 'Medicine',
		verb: 'Taken',
		label: 'Medicine',
		logKind: 'moment',
		waitMin: null,
		atTime: null,
		againMin: 30,
		runningMin: null,
		dailyAt: '08:00'
	},
	{
		id: 'filter',
		name: 'Change the filter',
		verb: 'Changed',
		label: 'A filter or a battery',
		logKind: 'moment',
		waitMin: 60 * DAY_MIN,
		atTime: '09:00',
		againMin: null,
		runningMin: null,
		dailyAt: null
	}
];
