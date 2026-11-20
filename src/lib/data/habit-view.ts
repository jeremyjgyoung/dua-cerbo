// Turns habit rows and their day records into what the screens show.

import { addDays, type Day } from '#lib/utils/dates.js';
import {
	dayStates,
	isDue,
	longestStreak,
	percent,
	repeatText,
	streak,
	streakText,
	streakUnit,
	tally,
	type DayState,
	type Record
} from './habits';
import { splitWords } from './refs';
import type { TodoRow } from './tasks';

export interface HabitView {
	id: string;
	title: string;
	repeat: string;
	start: Day;
	tags: string[];
	durationMin: number | null;
	time: string | null;
	/** "every day · 10m" */
	plan: string;
	dueToday: boolean;
	today: DayState;
	streak: number;
	unit: 'day' | 'week' | 'time';
	/** "12 days" */
	streakText: string;
	/** "12d", "7x", "1w": for small chips. */
	streakShort: string;
	longest: number;
	/** Every day from the first day of the habit to today. */
	states: { day: Day; state: DayState }[];
}

export function habitView(
	row: TodoRow,
	records: ReadonlyMap<Day, Record> | undefined,
	today: Day
): HabitView {
	const repeat = row.repeat!;
	const start = row.due_day ?? today;
	const recs = records ?? new Map<Day, Record>();
	const states = dayStates(repeat, start, start, today, recs, today);
	const list = states.map((s) => s.state);
	const n = streak(list);
	const unit = streakUnit(repeat);
	const est = row.duration_min ? ` · ${row.duration_min}m` : '';
	return {
		id: row.id,
		title: row.title,
		repeat,
		start,
		tags: splitWords(row.tags),
		durationMin: row.duration_min,
		time: row.due_time,
		plan: repeatText(repeat) + est,
		dueToday: isDue(repeat, today, start),
		today: list[list.length - 1] ?? 'notdue',
		streak: n,
		unit,
		streakText: streakText(n, unit),
		streakShort: `${n}${unit === 'day' ? 'd' : unit === 'week' ? 'w' : 'x'}`,
		longest: longestStreak(list),
		states
	};
}

/** The states for the days of a window, which may start before the habit did. */
export function windowStates(h: HabitView, from: Day, to: Day): { day: Day; state: DayState }[] {
	const byDay = new Map(h.states.map((s) => [s.day, s.state]));
	const out: { day: Day; state: DayState }[] = [];
	for (let day = from; day <= to; day = addDays(day, 1)) {
		out.push({
			day,
			state: byDay.get(day) ?? (day > h.states[h.states.length - 1]?.day ? 'later' : 'notdue')
		});
	}
	return out;
}

/** "86%" of the settled days in a list of states. */
export function shareDone(states: readonly DayState[]): string {
	const t = tally(states);
	return percent(t.done, t.due);
}
