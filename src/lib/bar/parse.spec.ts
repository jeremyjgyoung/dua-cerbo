import { describe, expect, it } from 'vitest';
import { dayFromWord, parseBar } from './parse';

const FRI = '2026-11-20'; // a Friday

describe('parseBar', () => {
	it('reads the example: /to-do buy milk #grocery', () => {
		const p = parseBar('/to-do buy milk #grocery', FRI);
		expect(p.mode).toBe('add');
		expect(p.kind?.kind).toBe('todo');
		expect(p.title).toBe('buy milk');
		expect(p.tags).toEqual(['grocery']);
		expect(p.day).toBeUndefined();
		expect(p.isHabit).toBe(false);
	});

	it('knows the short forms of each command', () => {
		expect(parseBar('/t x', FRI).kind?.kind).toBe('todo');
		expect(parseBar('/todo x', FRI).kind?.kind).toBe('todo');
		expect(parseBar('/n x', FRI).kind?.kind).toBe('note');
		expect(parseBar('/j x', FRI).kind?.kind).toBe('journal');
		expect(parseBar('/e x', FRI).kind?.kind).toBe('event');
		expect(parseBar('/s x', FRI).kind?.kind).toBe('saved');
	});

	it('reads an estimate, a time and a day', () => {
		const p = parseBar('/to-do Call the bank 10m 9:30 tomorrow', FRI);
		expect(p.title).toBe('Call the bank');
		expect(p.durationMin).toBe(10);
		expect(p.time).toBe('09:30');
		expect(p.day).toBe('2026-11-21');
	});

	it('reads hours and "10 min"', () => {
		expect(parseBar('/t write 2h', FRI).durationMin).toBe(120);
		expect(parseBar('/t write 10 min', FRI).durationMin).toBe(10);
	});

	it('reads a person, and a mention is not a day', () => {
		const p = parseBar('/to-do call @sam tomorrow', FRI);
		expect(p.people).toEqual(['sam']);
		expect(p.title).toBe('call');
		expect(p.day).toBe('2026-11-21');
	});

	it('makes a habit from a repeat rule', () => {
		const daily = parseBar('/to-do stretch 10m every day #health', FRI);
		expect(daily.isHabit).toBe(true);
		expect(daily.repeat).toBe('daily');
		expect(daily.title).toBe('stretch');
		expect(daily.durationMin).toBe(10);

		const weekly = parseBar('/to-do weekly review every fri', FRI);
		expect(weekly.repeat).toBe('weekly:5');
		expect(weekly.title).toBe('weekly review');
		expect(weekly.day).toBeUndefined();

		expect(parseBar('/t gym weekdays', FRI).repeat).toBe('weekdays');
	});

	it('only reads days and times for kinds that have them', () => {
		const p = parseBar('/journal Felt clear today after the walk #health', FRI);
		expect(p.title).toBe('Felt clear today after the walk');
		expect(p.tags).toEqual(['health']);
		expect(p.day).toBeUndefined();
	});

	it('does not read a day inside another word', () => {
		expect(parseBar("/t plan tomorrow's lunch", FRI).title).toBe("plan tomorrow's lunch");
		expect(parseBar('/t fix friday-night bug', FRI).day).toBeUndefined();
	});

	it('leaves a word alone once it is turned back to plain text', () => {
		const p = parseBar('/t read Tomorrow and tomorrow', FRI, new Set(['tomorrow']));
		expect(p.day).toBeUndefined();
		expect(p.title).toBe('read Tomorrow and tomorrow');
	});

	it('reads "someday" as no day', () => {
		expect(parseBar('/t learn to sail someday', FRI).day).toBeNull();
	});

	it('shows the menu for a slash with no known command', () => {
		expect(parseBar('/', FRI).mode).toBe('menu');
		expect(parseBar('/jo', FRI)).toMatchObject({ mode: 'menu', menuFilter: '/jo' });
	});

	it('finds tags, people and plain text', () => {
		expect(parseBar('#Gro', FRI)).toMatchObject({ mode: 'tag', query: 'gro' });
		expect(parseBar('@Sa', FRI)).toMatchObject({ mode: 'person', query: 'sa' });
		expect(parseBar('sync engine', FRI)).toMatchObject({ mode: 'search', query: 'sync engine' });
		expect(parseBar('   ', FRI).mode).toBe('empty');
	});
});

describe('dayFromWord', () => {
	it('takes a weekday name as the next such day after today', () => {
		expect(dayFromWord('mon', FRI)).toBe('2026-11-23');
		expect(dayFromWord('Friday', FRI)).toBe('2026-11-27');
		expect(dayFromWord('sat', FRI)).toBe('2026-11-21');
	});

	it('reads the words after ">" as the to-do to go under', () => {
		const p = parseBar('/to-do sketch the tables 30m > Draft the task data model', FRI);
		expect(p.title).toBe('sketch the tables');
		expect(p.under).toBe('draft the task data model');
		expect(p.durationMin).toBe(30);
		// A tag after the ">" belongs to the name, and a note has no ">".
		expect(parseBar('/to-do a > b #c', FRI).under).toBe('b #c');
		expect(parseBar('/note a > b', FRI)).toMatchObject({ title: 'a > b', under: null });
		expect(parseBar('/to-do plain', FRI).under).toBeNull();
	});

	it('reads the word after "+" as the project of a to-do', () => {
		const p = parseBar('/to-do check board bag fees +lisbon-trip wed #travel', FRI);
		expect(p.title).toBe('check board bag fees');
		expect(p.project).toBe('lisbon-trip');
		expect(p.tags).toEqual(['travel']);
		expect(p.dayWord).toBe('wed');
		// A plus sign inside a word, or in another kind, is plain text.
		expect(parseBar('/to-do pay 20+5 euros', FRI).project).toBeNull();
		expect(parseBar('/note a +b', FRI)).toMatchObject({ title: 'a +b', project: null });
	});

	it('knows the command for a project', () => {
		const p = parseBar('/project Garden beds for spring #home', FRI);
		expect(p.kind?.kind).toBe('project');
		expect(p.title).toBe('Garden beds for spring');
		expect(p.tags).toEqual(['home']);
		expect(parseBar('/p Garden', FRI).kind?.kind).toBe('project');
	});

	it('keeps the day words of a checklist in the plain text, for a name that holds them', () => {
		const p = parseBar('/checklist packing: Bali trip fri 09:00 #travel', FRI);
		expect(p.kind?.kind).toBe('checklist');
		expect(p).toMatchObject({
			title: 'packing: Bali trip',
			plain: 'packing: Bali trip fri 09:00',
			dayWord: 'fri',
			time: '09:00',
			make: false,
			tags: ['travel']
		});
		// After "new", nothing is read as a day: it is all the name of the new checklist.
		expect(parseBar('/checklist new friday shutdown #work', FRI)).toMatchObject({
			make: true,
			title: 'friday shutdown',
			plain: 'friday shutdown',
			day: undefined,
			tags: ['work']
		});
		expect(parseBar('/c newsletter', FRI)).toMatchObject({ make: false, title: 'newsletter' });
		expect(parseBar('/checklist new', FRI)).toMatchObject({ make: true, title: '' });
	});

	it('reads /start as the timer, with the words that name the to-do', () => {
		expect(parseBar('/start Review sync engine', FRI)).toMatchObject({
			mode: 'start',
			query: 'review sync engine'
		});
		expect(parseBar('/start', FRI)).toMatchObject({ mode: 'start', query: '' });
		// A longer word that starts the same way is not the command.
		expect(parseBar('/started', FRI).mode).toBe('menu');
	});

	it('reads "/space" as opening a space, and "/space new" as making one', () => {
		expect(parseBar('/space work', FRI)).toMatchObject({
			mode: 'space',
			query: 'work',
			make: false
		});
		expect(parseBar('/sp  Side  projects', FRI)).toMatchObject({
			mode: 'space',
			query: 'Side projects'
		});
		expect(parseBar('/space new Garden', FRI)).toMatchObject({
			mode: 'space',
			query: 'Garden',
			make: true
		});
		expect(parseBar('/space', FRI)).toMatchObject({ mode: 'space', query: '' });
	});
});
