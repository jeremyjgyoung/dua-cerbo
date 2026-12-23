// Reads the text typed in the search-and-add bar. A pure function: text in, meaning out.
//
//   buy milk                          search everything
//   #gro                              find a tag
//   @sam                              find a person
//   /                                 choose what to add
//   /to-do buy milk #grocery 10m      add a to-do with a tag and an estimate
//   /to-do call @sam tomorrow 12:30   add a to-do that mentions Sam, due tomorrow at 12:30
//   /to-do stretch 10m every day      add a habit (a to-do that repeats)
//   /note, /journal, /event, /save    add to the other areas
//   /track water the ferns every 3 days   add a tracker, with an alert after each wait
//   /log watered the ferns            write down one time of a tracker
//   /space work, /space new garden    open another space, or make one and open it
//
// Days are plain words (today, tomorrow, fri) because @ means a person.

import { kindForCommand, type Kind } from '#lib/design/kinds.js';
import { repeatFromWords, repeatText } from '#lib/data/habits.js';
import { PERSON_RE as PERSON, TAG_RE as TAG } from '#lib/data/refs.js';
import { parseTrack } from '#lib/data/tracker-words.js';
import { addDays, isoWeekday, type Day } from '#lib/utils/dates.js';

export type BarMode =
	'empty' | 'search' | 'tag' | 'person' | 'menu' | 'add' | 'start' | 'log' | 'space';

export interface Parsed {
	mode: BarMode;
	/** In add mode: the kind being added. */
	kind: Kind | null;
	/** In menu mode: what was typed after the slash, to narrow the choices. */
	menuFilter: string;
	/**
	 * In search, tag and person mode: the text to look for. In log mode: the words after "/log".
	 * In space mode: the name of the space, and `make` is true after "/space new".
	 */
	query: string;
	title: string;
	tags: string[];
	people: string[];
	durationMin: number | null;
	time: string | null;
	/** undefined: no day word was typed. null: "someday". */
	day: Day | null | undefined;
	/** The day word as typed, for the preview. */
	dayWord: string | null;
	repeat: string | null;
	repeatLabel: string | null;
	/** A to-do with a repeat rule. */
	isHabit: boolean;
	/** In add mode: the text after the command. Used when the mode is changed by a button. */
	rest: string;
	/**
	 * For a to-do: the words after ">", which name the to-do it goes under as a step.
	 * "/to-do sketch the tables > draft the data model".
	 */
	under: string | null;
	/** For a to-do: the word after "+", which names the project it goes into. */
	project: string | null;
	/** For a checklist: true after "/checklist new", which always makes a checklist. */
	make: boolean;
	/** For a checklist: the text with the day and time words in, without tags. A name may hold them. */
	plain: string;
	/** For a tracker: the wait after the last time, in minutes, and the time of day for a wait in days. */
	waitMin: number | null;
	waitAt: string | null;
	/** The words as typed that were read as an estimate, time, day, repeat rule or wait. */
	words: { duration?: string; time?: string; day?: string; repeat?: string; wait?: string };
}

const DURATION = /(^|\s)(\d{1,3})\s?(min|m|h)(?=\s|$)/i;
const TIME = /(^|\s)([01]?\d|2[0-3]):([0-5]\d)(?=\s|$)/;
const REPEAT =
	/(^|\s)(every\s?day|daily|every weekday|weekdays|every week|weekly|every (?:mon|tue|wed|thu|fri|sat|sun)[a-z]*)(?=\s|$)/i;
const DAY =
	/(^|\s)(today|tomorrow|someday|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)(?=\s|$)/i;
const WEEKDAYS = ['mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'];
const PROJECT = /(^|\s)\+([\p{L}\p{N}_-]+)/u;
const UNDER = /\s>\s*([^>]*\S)\s*$/;

const blank = (mode: BarMode): Parsed => ({
	mode,
	kind: null,
	menuFilter: '',
	query: '',
	title: '',
	tags: [],
	people: [],
	durationMin: null,
	time: null,
	day: undefined,
	dayWord: null,
	repeat: null,
	repeatLabel: null,
	isHabit: false,
	rest: '',
	under: null,
	project: null,
	make: false,
	plain: '',
	waitMin: null,
	waitAt: null,
	words: {}
});

/** The day a day word means. A weekday name means the next such day after today. */
export function dayFromWord(word: string, today: Day): Day | null {
	const w = word.toLowerCase();
	if (w === 'today') return today;
	if (w === 'tomorrow') return addDays(today, 1);
	if (w === 'someday') return null;
	const target = WEEKDAYS.indexOf(w.slice(0, 3)) + 1;
	const ahead = (target - isoWeekday(today) + 7) % 7 || 7;
	return addDays(today, ahead);
}

/**
 * `ignored` holds words that were read as a day, time, estimate or repeat rule,
 * but that the person turned back into plain text.
 */
export function parseBar(
	text: string,
	today: Day,
	ignored: ReadonlySet<string> = new Set()
): Parsed {
	const t = text.trim();
	if (t === '') return blank('empty');

	if (t.startsWith('#'))
		return { ...blank('tag'), query: t.slice(1).split(/\s+/)[0].toLowerCase() };
	if (t.startsWith('@'))
		return { ...blank('person'), query: t.slice(1).split(/\s+/)[0].toLowerCase() };
	if (!t.startsWith('/')) return { ...blank('search'), query: t };

	const first = t.split(/\s+/)[0];
	// "/start draft the model" starts the timer on a to-do. It adds nothing.
	if (first.toLowerCase() === '/start')
		return { ...blank('start'), query: t.slice(first.length).trim().toLowerCase() };
	// "/log watered the ferns" writes down one time of a tracker. It adds no item.
	if (first.toLowerCase() === '/log' || first.toLowerCase() === '/l')
		return { ...blank('log'), query: t.slice(first.length).trim() };
	// "/space work" opens another space. "/space new garden" makes one and opens it.
	if (first.toLowerCase() === '/space' || first.toLowerCase() === '/sp') {
		const words = t.slice(first.length).trim().replace(/\s+/g, ' ');
		const fresh = /^new(?:\s+|$)/i.exec(words);
		return {
			...blank('space'),
			query: fresh ? words.slice(fresh[0].length) : words,
			make: !!fresh
		};
	}
	const kind = kindForCommand(first);
	if (!kind) return { ...blank('menu'), menuFilter: first.toLowerCase() };

	const out = blank('add');
	out.kind = kind;
	out.rest = t.slice(first.length).trim();
	let rest = ' ' + out.rest;

	if (kind.kind === 'todo') {
		// Everything after the last ">" names the to-do this one goes under.
		const u = UNDER.exec(rest);
		if (u) {
			out.under = u[1].replace(/\s+/g, ' ').trim().toLowerCase();
			rest = rest.slice(0, u.index);
		}
	}

	if (kind.kind === 'todo') {
		const pr = PROJECT.exec(rest);
		if (pr) {
			out.project = pr[2].toLowerCase();
			rest = rest.slice(0, pr.index) + ' ' + rest.slice(pr.index + pr[0].length);
		}
	}

	for (const m of rest.matchAll(TAG)) out.tags.push(m[2].toLowerCase());
	rest = rest.replace(TAG, ' ');
	for (const m of rest.matchAll(PERSON)) out.people.push(m[2].toLowerCase());
	rest = rest.replace(PERSON, ' ');

	if (kind.kind === 'checklist') {
		// "/checklist new friday shutdown": the name is everything after "new", day words and all.
		const fresh = /^\s*new(?:\s+|$)/i.exec(rest);
		if (fresh) {
			out.make = true;
			rest = ' ' + rest.slice(fresh[0].length);
		}
		out.plain = rest.replace(/\s+/g, ' ').trim();
		if (out.make) {
			out.title = out.plain;
			return out;
		}
	}

	if (kind.kind === 'tracker') {
		// "/track water the monstera every 7 days at 09:00": the wait is the first alert.
		const ask = parseTrack(rest);
		out.title = ask.title;
		out.waitMin = ask.waitMin;
		out.waitAt = ask.atTime;
		if (ask.waitWords) out.words.wait = ask.waitWords;
		return out;
	}

	// Takes the last match out of the text. The last one, because rule words are
	// usually typed at the end: in "weekly review every fri" the rule is "every fri".
	const take = (re: RegExp): RegExpExecArray | null => {
		const all = [...rest.matchAll(new RegExp(re.source, re.flags.replace('g', '') + 'g'))].filter(
			(m) => !ignored.has(m[0].trim().toLowerCase())
		);
		const m = all[all.length - 1];
		if (!m) return null;
		rest = rest.slice(0, m.index) + ' ' + rest.slice(m.index + m[0].length);
		return m;
	};

	if (kind.kind === 'todo') {
		// Before the day words, so "every fri" is not read as the day "fri".
		const m = take(REPEAT);
		if (m) {
			out.words.repeat = m[0].trim().toLowerCase();
			out.repeat = repeatFromWords(m[2], today);
			out.repeatLabel = out.repeat ? repeatText(out.repeat) : null;
			out.isHabit = out.repeat !== null;
		}
	}
	if (kind.timed) {
		const dur = take(DURATION);
		if (dur) {
			out.words.duration = dur[0].trim().toLowerCase();
			out.durationMin = dur[3].toLowerCase() === 'h' ? Number(dur[2]) * 60 : Number(dur[2]);
		}
		const time = take(TIME);
		if (time) {
			out.words.time = time[0].trim().toLowerCase();
			out.time = `${time[2].padStart(2, '0')}:${time[3]}`;
		}
		const day = take(DAY);
		if (day) {
			out.words.day = day[0].trim().toLowerCase();
			out.dayWord = day[2].toLowerCase();
			out.day = dayFromWord(day[2], today);
		}
	}

	out.title = rest.replace(/\s+/g, ' ').trim();
	return out;
}
