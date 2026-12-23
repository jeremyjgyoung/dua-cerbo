import { describe, expect, it } from 'vitest';
import { parseBar } from '#lib/bar/parse.js';
import { readSpoken } from './spoken';

const FRI = '2026-11-20'; // a Friday
const typed = (words: string, known = {}) => readSpoken(words, known).typed;

describe('what was said, as it would have been typed', () => {
	it('reads "slash" and a kind as the command, and "hashtag" as a tag', () => {
		expect(typed('Slash note Make sure to eat the leftovers hashtag food')).toBe(
			'/note Make sure to eat the leftovers #food'
		);
		// As the browser sometimes writes it: the sign is there, with a capital or a space.
		expect(typed('Slash note Make sure To Leftovers #Food')).toBe(
			'/note Make sure To Leftovers #food'
		);
		expect(typed('/ note the door code is 4321 # Home.')).toBe('/note The door code is 4321 #home');
		expect(typed('forward slash to do, call the bank.')).toBe('/to-do Call the bank');
	});

	it('reads a kind word at the start with no slash', () => {
		expect(typed('to do make breakfast hashtag to do')).toBe('/to-do Make breakfast #to-do');
		expect(typed('To-do: call the bank')).toBe('/to-do Call the bank');
		expect(typed('note the door code is 4321')).toBe('/note The door code is 4321');
		expect(typed('new event dinner with Priya')).toBe('/event Dinner with Priya');
		expect(typed('add a to-do to call the bank')).toBe('/to-do Call the bank');
		expect(typed('grocery oat milk x2')).toBe('/grocery Oat milk x2');
		expect(typed('journal a slow day, and a good one')).toBe('/journal A slow day, and a good one');
	});

	it('reads the ways a to-do or a grocery thing is asked for', () => {
		expect(typed('remind me to water the ferns')).toBe('/to-do Water the ferns');
		expect(typed('Remember to renew the passport.')).toBe('/to-do Renew the passport');
		expect(typed('add oat milk to the grocery list')).toBe('/grocery Oat milk');
		expect(typed('put two lemons on my shopping list.')).toBe('/grocery Two lemons');
	});

	it('leaves words with no kind as they are, for the inbox', () => {
		const s = readSpoken('ask mira about the cabin');
		expect(s).toEqual({
			typed: 'Ask mira about the cabin',
			plain: 'Ask mira about the cabin',
			command: null
		});
		// Everyday words are not commands unless "slash" is said first.
		expect(readSpoken('buy a rain jacket').command).toBeNull();
		expect(readSpoken('start the laundry').command).toBeNull();
		expect(readSpoken('save the date').command).toBeNull();
		expect(typed('slash buy rain jacket $129')).toBe('/buy Rain jacket $129');
		expect(typed('slash start draft the model')).toBe('/start Draft the model');
		// A kind word with nothing after it is only a word.
		expect(readSpoken('To do').command).toBeNull();
		// "slash" before a word that is no command changes nothing.
		expect(typed('slash and burn the old drafts')).toBe('Slash and burn the old drafts');
	});

	it('makes the signs in a capture too, so its tag is not lost', () => {
		expect(typed('pick up the leftovers hashtag food')).toBe('Pick up the leftovers #food');
		expect(typed('lunch with at sign Sam, hashtag work.')).toBe('Lunch with @sam #work');
	});

	it('finds a tag that exists, also one of two words', () => {
		const known = { tags: ['meal-prep', 'food'] };
		expect(typed('note cook the lentils hashtag meal prep', known)).toBe(
			'/note Cook the lentils #meal-prep'
		);
		expect(typed('note cook the lentils hash tag meal plan', known)).toBe(
			'/note Cook the lentils #meal plan'
		);
		// "tag" is also a plain word: it is a sign only before a tag that exists.
		expect(typed('note the lentils were good, tag it food', known)).toBe(
			'/note The lentils were good #food'
		);
		expect(typed('note cut the price tag off the coat', known)).toBe(
			'/note Cut the price tag off the coat'
		);
	});

	it('reads a mention, and a project and a step for a to-do', () => {
		const known = { people: ['sam'], projects: ['Bali trip', 'Kitchen'] };
		expect(typed('to do send the invoice, mention Sam', known)).toBe(
			'/to-do Send the invoice @sam'
		);
		expect(typed('to do mention the budget to Sam', known)).toBe(
			'/to-do Mention the budget to Sam'
		);
		expect(typed('to do book the flights plus bali', known)).toBe('/to-do Book the flights +bali');
		expect(typed('to do book the flights in project Bali trip', known)).toBe(
			'/to-do Book the flights +bali-trip'
		);
		expect(typed('to do two plus two', known)).toBe('/to-do Two plus two');
		expect(typed('to do sketch the tables as a step of draft the data model')).toBe(
			'/to-do Sketch the tables > draft the data model'
		);
	});

	it('writes a time, an estimate and a day as the bar reads them', () => {
		expect(typed('to do call the bank tomorrow at 9:30 a.m. for 10 minutes')).toBe(
			'/to-do Call the bank tomorrow 09:30 10m'
		);
		expect(typed('event dinner with Priya on Friday at 7 PM')).toBe(
			'/event Dinner with Priya Friday 19:00'
		);
		expect(typed('event lunch at noon')).toBe('/event Lunch 12:00');
		expect(typed('to do renew the passport, by friday.')).toBe('/to-do Renew the passport friday');
		expect(typed('to do stretch for half an hour every day')).toBe('/to-do Stretch 30m every day');
		expect(typed('to do write the report for 2 hours')).toBe('/to-do Write the report 2h');
		expect(typed('slash log nap 12:50 to 2:25 p.m.')).toBe('/log Nap 12:50 to 14:25');
		// A note is prose: its times stay as they were said.
		expect(typed('note the call at 7 p.m. went well')).toBe('/note The call at 7 p.m. went well');
		expect(typed('note back by 5 p.m.')).toBe('/note Back by 5 p.m.');
	});

	it('gives text that the bar reads as the same thing typed', () => {
		const p = parseBar(
			typed('to do call the bank, tomorrow at 9:30 a.m. for 10 minutes, hashtag money'),
			FRI
		);
		expect(p.mode).toBe('add');
		expect(p.kind?.kind).toBe('todo');
		expect(p.title).toBe('Call the bank');
		expect(p.tags).toEqual(['money']);
		expect(p.day).toBe('2026-11-21');
		expect(p.time).toBe('09:30');
		expect(p.durationMin).toBe(10);

		const e = parseBar(typed('slash event dinner with Priya on Friday at 7 PM'), FRI);
		expect(e.kind?.kind).toBe('event');
		expect(e.title).toBe('Dinner with Priya');
		expect(e.time).toBe('19:00');
		expect(e.dayWord).toBe('friday');
	});

	it('gives nothing for nothing', () => {
		expect(readSpoken('   ')).toEqual({ typed: '', plain: '', command: null });
	});
});
