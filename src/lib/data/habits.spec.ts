import { describe, expect, it } from 'vitest';
import { openTestDb } from '#lib/db/test-db.js';
import { addItem } from './add';
import {
	changeRepeat,
	dayStates,
	daysOfRepeat,
	isDue,
	longestStreak,
	readEarlier,
	repeatFromDays,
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

describe('a rule that is changed', () => {
	const DEVICE = 'test-device';
	// Monday 16 November 2026 to Friday 20 November 2026.
	const MON = '2026-11-16';
	const FRI = '2026-11-20';

	it('is written in its shortest form from the days it is due on', () => {
		expect(repeatFromDays([1, 2, 3, 4, 5, 6, 7])).toBe('daily');
		expect(repeatFromDays([5, 1, 3, 2, 4])).toBe('weekdays');
		expect(repeatFromDays([3, 1, 3])).toBe('weekly:1,3');
		expect(repeatFromDays([])).toBeNull();
		expect(daysOfRepeat('weekdays')).toEqual([1, 2, 3, 4, 5]);
		expect(daysOfRepeat('weekly:2,6')).toEqual([2, 6]);
	});

	it('leaves the days before the change as they were', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, {
			kind: 'todo',
			title: 'Stretch',
			repeat: 'daily',
			day: MON,
			at: new Date(2026, 10, 16, 8).getTime()
		});
		const records = new Map<string, Record>([
			[MON, 'done'],
			['2026-11-17', 'done']
		]);
		const rule = async () =>
			(
				await db.query<{ repeat: string; repeat_before: string | null }>(
					'SELECT repeat, repeat_before FROM todos WHERE item_id = ?',
					[id]
				)
			)[0];
		const pattern = async (today: string) => {
			const r = await rule();
			return dayStates(r.repeat, MON, MON, today, records, today, readEarlier(r.repeat_before))
				.map((s) => s.state[0])
				.join('');
		};
		expect(await pattern(FRI)).toBe('ddmmo');

		// From Friday on it is due on Mondays only. Wednesday and Thursday stay missed, as they were.
		expect(await changeRepeat(db, DEVICE, id, 'weekly:1', FRI)).toBe(true);
		expect(await changeRepeat(db, DEVICE, id, 'weekly:1', FRI)).toBe(false);
		expect(await pattern(FRI)).toBe('ddmmn');
		expect(readEarlier((await rule()).repeat_before)).toEqual([
			{ until: '2026-11-19', repeat: 'daily' }
		]);

		// Changed again on the same day: the rule of this morning was in force on no day.
		expect(await changeRepeat(db, DEVICE, id, 'weekdays', FRI)).toBe(true);
		expect(await pattern(FRI)).toBe('ddmmo');
		expect(readEarlier((await rule()).repeat_before)).toEqual([
			{ until: '2026-11-19', repeat: 'daily' }
		]);

		// And once more the Monday after: weekdays held from Friday to Sunday.
		expect(await changeRepeat(db, DEVICE, id, 'weekly:6', '2026-11-23')).toBe(true);
		expect(readEarlier((await rule()).repeat_before)).toEqual([
			{ until: '2026-11-19', repeat: 'daily' },
			{ until: '2026-11-22', repeat: 'weekdays' }
		]);
		expect(await pattern('2026-11-23')).toBe('ddmmmnnn');
		expect(isDue('weekly:6', '2026-11-18', MON, readEarlier((await rule()).repeat_before))).toBe(
			true
		);
	});

	it('is not for a plain to-do', async () => {
		const db = await openTestDb();
		const id = await addItem(db, DEVICE, { kind: 'todo', title: 'Call the bank' });
		expect(await changeRepeat(db, DEVICE, id, 'daily', FRI)).toBe(false);
	});
});
