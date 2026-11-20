import { describe, expect, it } from 'vitest';
import {
	dayStates,
	isDue,
	longestStreak,
	repeatFromWords,
	repeatText,
	streak,
	tally,
	type DayState,
	type Record
} from './habits';

// x done, o missed, s skipped, - not due, t open today
const states = (pattern: string): DayState[] =>
	pattern
		.split('')
		.map(
			(c) => ({ x: 'done', o: 'missed', s: 'skipped', '-': 'notdue', t: 'open' })[c] as DayState
		);

describe('streak', () => {
	it('counts done days back from today', () => {
		expect(streak(states('oxxx'))).toBe(3);
	});
	it('is not broken by a skipped day, a day that is not due, or today still open', () => {
		expect(streak(states('oxsx-xt'))).toBe(3);
	});
	it('is ended by a missed day', () => {
		expect(streak(states('xxxox'))).toBe(1);
		expect(streak(states('xxxo'))).toBe(0);
	});
	it('matches the tracker design: stretch has 12 days in a row', () => {
		expect(streak(states('xoxxxxo' + 'xxxxxxx' + 'xxxoxxx' + 'xxxxxxx' + 'xx'))).toBe(12);
	});
});

describe('longestStreak and tally', () => {
	it('finds the longest run', () => {
		expect(longestStreak(states('xxoxxxsxox'))).toBe(4);
	});
	it('leaves skipped days out of the share done', () => {
		expect(tally(states('xxosx-t'))).toEqual({ done: 3, due: 4 });
	});
});

describe('repeat rules', () => {
	const MON = '2026-11-16';
	it('know which days are due', () => {
		expect(isDue('daily', '2026-11-21', MON)).toBe(true);
		expect(isDue('weekdays', '2026-11-21', MON)).toBe(false); // Saturday
		expect(isDue('weekly:2,4,6', '2026-11-17', MON)).toBe(true); // Tuesday
		expect(isDue('weekly:2,4,6', '2026-11-18', MON)).toBe(false);
		expect(isDue('daily', '2026-11-15', MON)).toBe(false); // before the first day
	});
	it('are read from words and written back as words', () => {
		expect(repeatFromWords('Every Day', MON)).toBe('daily');
		expect(repeatFromWords('weekly', MON)).toBe('weekly:1');
		expect(repeatFromWords('every friday', MON)).toBe('weekly:5');
		expect(repeatFromWords('sometimes', MON)).toBeNull();
		expect(repeatText('daily')).toBe('every day');
		expect(repeatText('weekly:5')).toBe('every Friday');
		expect(repeatText('weekly:2,4,6')).toBe('Tue, Thu, Sat');
	});
});

describe('dayStates', () => {
	it('marks past due days with no record as missed, and today as open', () => {
		const records = new Map<string, Record>([
			['2026-11-16', 'done'],
			['2026-11-17', 'skipped'],
			['2026-11-19', 'open']
		]);
		const got = dayStates('daily', '2026-11-16', '2026-11-15', '2026-11-21', records, '2026-11-20');
		expect(got.map((g) => g.state)).toEqual([
			'notdue',
			'done',
			'skipped',
			'missed',
			'missed',
			'open',
			'later'
		]);
	});
});
