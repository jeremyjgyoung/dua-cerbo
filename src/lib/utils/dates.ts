// Days are local calendar dates written as 'YYYY-MM-DD'. Comparing two of these
// strings compares the dates, so they sort and filter correctly in SQL.

export type Day = string;

const pad = (n: number) => (n < 10 ? '0' : '') + n;

export function toDay(d: Date): Day {
	return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Noon, so that adding days never slips across a clock change. */
export function fromDay(day: Day): Date {
	const [y, m, d] = day.split('-').map(Number);
	return new Date(y, m - 1, d, 12);
}

export function addDays(day: Day, n: number): Day {
	const d = fromDay(day);
	d.setDate(d.getDate() + n);
	return toDay(d);
}

export function diffDays(a: Day, b: Day): number {
	return Math.round((fromDay(a).getTime() - fromDay(b).getTime()) / 86_400_000);
}

/** 1 is Monday, 7 is Sunday. */
export function isoWeekday(day: Day): number {
	return fromDay(day).getDay() || 7;
}

export function mondayOf(day: Day): Day {
	return addDays(day, 1 - isoWeekday(day));
}

/** ISO week number. */
export function weekNumber(day: Day): number {
	const d = fromDay(day);
	d.setDate(d.getDate() + 4 - (d.getDay() || 7));
	const yearStart = new Date(d.getFullYear(), 0, 1, 12);
	return Math.ceil(((d.getTime() - yearStart.getTime()) / 86_400_000 + 1) / 7);
}

export function dayOfYear(day: Day): number {
	const d = fromDay(day);
	return Math.round((d.getTime() - new Date(d.getFullYear(), 0, 1, 12).getTime()) / 86_400_000) + 1;
}

/** The millisecond range that a local day covers: [start, end). */
export function dayRange(day: Day): [number, number] {
	const [y, m, d] = day.split('-').map(Number);
	return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
}

const WEEKDAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const MONTHS = [
	'January',
	'February',
	'March',
	'April',
	'May',
	'June',
	'July',
	'August',
	'September',
	'October',
	'November',
	'December'
];

export const weekdayName = (day: Day) => WEEKDAYS[isoWeekday(day) - 1];
export const weekdayShort = (day: Day) => WEEKDAYS[isoWeekday(day) - 1].slice(0, 3);
export const monthName = (day: Day) => MONTHS[fromDay(day).getMonth()];
export const monthShort = (day: Day) => monthName(day).slice(0, 3);
export const dayOfMonth = (day: Day) => fromDay(day).getDate();

/** "Tuesday, 17 November" */
export const longDay = (day: Day) => `${weekdayName(day)}, ${dayOfMonth(day)} ${monthName(day)}`;
/** "Tue 17" */
export const shortDay = (day: Day) => `${weekdayShort(day)} ${dayOfMonth(day)}`;
/** "Wed 13 Jan": a day that may be far away, so it names its month. */
export const dateText = (day: Day) => `${weekdayShort(day)} ${dayOfMonth(day)} ${monthShort(day)}`;

/** "09:05" from a timestamp, in local time. */
const MONTH_WORDS = [
	'jan',
	'feb',
	'mar',
	'apr',
	'may',
	'jun',
	'jul',
	'aug',
	'sep',
	'oct',
	'nov',
	'dec'
];

/**
 * The day that "11 dec", "dec 11" or "11 december" means: the next such date, today or later.
 * Returns null for words that are no date, and for a date that does not exist (31 feb).
 */
export function dayFromDateWords(words: string, today: Day): Day | null {
	const m =
		/^\s*(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]{3,9})\.?\s*$/i.exec(words) ??
		/^\s*([a-z]{3,9})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\s*$/i.exec(words);
	if (!m) return null;
	const [dayText, monthText] = /^\d/.test(m[1]) ? [m[1], m[2]] : [m[2], m[1]];
	const word = monthText.toLowerCase();
	const month = MONTH_WORDS.findIndex(
		(w, i) => word === w || word === MONTHS[i].toLowerCase() || (word === 'sept' && w === 'sep')
	);
	const date = Number(dayText);
	if (month < 0 || date < 1) return null;
	const year = fromDay(today).getFullYear();
	for (const y of [year, year + 1]) {
		const d = new Date(y, month, date);
		if (d.getMonth() !== month) return null;
		const day = toDay(d);
		if (day >= today) return day;
	}
	return null;
}

export function clockTime(ms: number): string {
	const d = new Date(ms);
	return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** 'HH:MM' to minutes after midnight. */
export function toMinutes(time: string): number {
	const [h, m] = time.split(':').map(Number);
	return h * 60 + m;
}

/** A time of day ('HH:MM') on a day, as a timestamp. */
export function atOnDay(day: Day, time: string): number {
	const d = fromDay(day);
	const min = toMinutes(time);
	d.setHours(Math.floor(min / 60), min % 60, 0, 0);
	return d.getTime();
}

export function fromMinutes(min: number): string {
	return `${pad(Math.floor(min / 60) % 24)}:${pad(min % 60)}`;
}

/** 220 to "3h40m"; 45 to "45m". */
export function durationText(min: number): string {
	if (min < 60) return `${min}m`;
	const h = Math.floor(min / 60);
	const m = min % 60;
	return m === 0 ? `${h}h` : `${h}h${pad(m)}m`;
}
