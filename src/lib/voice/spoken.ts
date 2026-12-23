// Turns what was heard into what would have been typed in the bar. A pure function: words in, text out.
//
//   slash note make sure to eat the leftovers hashtag food    /note Make sure to eat the leftovers #food
//   to do call the bank tomorrow at 9:30 a.m. for 10 minutes  /to-do Call the bank tomorrow 09:30 10m
//   remind me to water the ferns on friday                    /to-do Water the ferns friday
//   add oat milk to the grocery list                          /grocery Oat milk
//   ask mira about the cabin                                  Ask mira about the cabin
//
// A command is read only at the start: after the word "slash", or as one of a few kind words
// that are safe to say bare ("to do", "note", "journal", "event", "grocery"). Words with no
// command stay a capture for the inbox, with their spoken signs ("hashtag food") still made
// into typed ones ("#food").

import { kindForCommand } from '#lib/design/kinds.js';
import { projectSlug } from '#lib/data/projects.js';

/** What the app already holds, so that words can be matched to it. All are optional. */
export interface Known {
	/** The names of the tags, in lower case. "hashtag meal prep" finds the tag "meal-prep". */
	tags?: readonly string[];
	/** The handles of the people, in lower case. "mention sam" is a mention only for a known person. */
	people?: readonly string[];
	/** The names of the projects. "plus bali" is a project only when one begins that way. */
	projects?: readonly string[];
}

export interface Spoken {
	/** What would have been typed in the bar: "/to-do Call the bank tomorrow 09:30 #money". */
	typed: string;
	/** The words with their signs but with no command, for a capture in the inbox. */
	plain: string;
	/** The command that was heard, such as "/note", or null when none was. */
	command: string | null;
}

// The words that name each command after "slash". The first that fits is taken.
const COMMANDS: [RegExp, string][] = [
	[/^(?:to[\s-]?dos?|todos?|tasks?)(?![\p{L}\p{N}])/iu, '/to-do'],
	[/^notes?(?![\p{L}\p{N}])/iu, '/note'],
	[/^journal(?![\p{L}\p{N}])/iu, '/journal'],
	[/^events?(?![\p{L}\p{N}])/iu, '/event'],
	[/^saved?(?![\p{L}\p{N}])/iu, '/save'],
	[/^(?:grocery|groceries)(?![\p{L}\p{N}])/iu, '/grocery'],
	[/^(?:to\s+)?buy(?![\p{L}\p{N}])/iu, '/buy'],
	[/^projects?(?![\p{L}\p{N}])/iu, '/project'],
	[/^check\s?lists?(?![\p{L}\p{N}])/iu, '/checklist'],
	[/^track(?:er)?(?![\p{L}\p{N}])/iu, '/track'],
	[/^log(?![\p{L}\p{N}])/iu, '/log'],
	[/^start(?![\p{L}\p{N}])/iu, '/start'],
	[/^spaces?(?![\p{L}\p{N}])/iu, '/space']
];
/** The commands that are also read with no "slash" before them. The others are everyday words. */
const BARE = new Set(['/to-do', '/note', '/journal', '/event', '/grocery']);
/** The commands whose words may hold a day, a time or an estimate. */
const TIMED = new Set(['/to-do', '/event']);

const DAY_WORD =
	'(?:today|tomorrow|someday|mon(?:day)?|tue(?:sday)?|wed(?:nesday)?|thu(?:rsday)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)';
const CLOCK = '\\d{1,2}:\\d{2}';
const ESTIMATE = '\\d{1,3}(?:m|h)';

function commandAt(text: string): { command: string; rest: string } | null {
	for (const [re, command] of COMMANDS) {
		const m = re.exec(text);
		if (m) return { command, rest: text.slice(m[0].length).replace(/^[\s,.:;-]+/, '') };
	}
	return null;
}

/** A word as it is compared: lower case, with no marks around it. */
const bare = (word: string | undefined): string =>
	(word ?? '').toLowerCase().replace(/^[^\p{L}\p{N}#@+]+|[^\p{L}\p{N}]+$/gu, '');
/** A word as it is written after "#" or "@": only what a tag or a handle may hold. */
const nameOf = (word: string | undefined): string =>
	(word ?? '').toLowerCase().replace(/[^\p{L}\p{N}_-]+/gu, '');

/**
 * The tag that the words from `at` on name. A tag that exists wins, also one of two or three
 * words ("meal prep" for "meal-prep"). Otherwise it is the next word.
 */
function tagAt(
	words: string[],
	at: number,
	tags: readonly string[]
): { name: string; count: number } | null {
	for (let count = Math.min(3, words.length - at); count >= 1; count--) {
		const parts = words.slice(at, at + count).map(nameOf);
		if (parts.some((p) => !p)) continue;
		for (const join of ['-', '', '_']) {
			const name = parts.join(join);
			if (tags.includes(name)) return { name, count };
		}
	}
	// The app's own word: "hashtag to do" is the tag "to-do", not the tag "to".
	if (nameOf(words[at]) === 'to' && nameOf(words[at + 1]) === 'do')
		return { name: 'to-do', count: 2 };
	const name = nameOf(words[at]);
	return name ? { name, count: 1 } : null;
}

/** The project that the words from `at` on name: the most words that a project's name begins with. */
function projectAt(
	words: string[],
	at: number,
	projects: readonly string[]
): { slug: string; count: number } | null {
	const slugs = projects.map(projectSlug);
	for (let count = Math.min(3, words.length - at); count >= 1; count--) {
		const slug = projectSlug(words.slice(at, at + count).join(' '));
		if (slug && slugs.some((s) => s === slug || s.startsWith(slug + '-'))) return { slug, count };
	}
	return null;
}

/** Makes the signs that were said into the signs that are typed: "hashtag food" into "#food". */
function signs(text: string, known: Known, todo: boolean): string {
	const tags = known.tags ?? [];
	const people = known.people ?? [];
	// A sign that was heard as a sign, with a space after it, or with capitals.
	const joined = text
		.replace(/(^|\s)([#@])\s+(?=[\p{L}\p{N}])/gu, '$1$2')
		.replace(/(^|\s)([#@][\p{L}\p{N}_-]+)/gu, (_, lead: string, ref: string) => {
			return lead + ref.toLowerCase();
		});
	const words = joined.split(' ');
	const out: string[] = [];
	let i = 0;
	while (i < words.length) {
		const w = bare(words[i]);
		const two = `${w} ${bare(words[i + 1])}`;

		const hash =
			w === 'hashtag'
				? 1
				: two === 'hash tag' || two === 'pound sign' || two === 'hash sign'
					? 2
					: 0;
		if (hash) {
			const tag = tagAt(words, i + hash, tags);
			if (tag) {
				out.push('#' + tag.name);
				i += hash + tag.count;
				continue;
			}
		}
		// "tag it food", "tagged food": only for a tag that exists, as "tag" is also a plain word.
		if (w === 'tag' || w === 'tagged') {
			const skip = ['it', 'as', 'with'].includes(bare(words[i + 1])) ? 2 : 1;
			const tag = tagAt(words, i + skip, tags);
			if (tag && tags.includes(tag.name)) {
				out.push('#' + tag.name);
				i += skip + tag.count;
				continue;
			}
		}
		if (two === 'at sign' || two === 'at symbol') {
			const handle = nameOf(words[i + 2]);
			if (handle) {
				out.push('@' + handle);
				i += 3;
				continue;
			}
		}
		// "mention sam": only for a person who is known, as "mention" is also a plain word.
		if (w === 'mention' || w === 'mentioning') {
			const handle = nameOf(words[i + 1]);
			if (handle && people.includes(handle)) {
				out.push('@' + handle);
				i += 2;
				continue;
			}
		}
		if (todo && known.projects?.length) {
			const lead = w === 'plus' ? 1 : two === 'in project' ? 2 : 0;
			const project = lead ? projectAt(words, i + lead, known.projects) : null;
			if (project) {
				out.push('+' + project.slug);
				i += lead + project.count;
				continue;
			}
		}
		out.push(words[i]);
		i++;
	}
	let made = out.join(' ');
	// "sketch the tables as a step of draft the data model" is typed with ">".
	if (todo) made = made.replace(/\s+as a (?:step|sub[\s-]?task) (?:of|under)\s+(?=\S)/i, ' > ');
	// A comma that was heard before a sign belongs to the sentence, not to the title.
	return made.replace(/\s*[,;]\s+(?=[#@+>])/g, ' ');
}

const two = (n: number): string => String(n).padStart(2, '0');

/** "7 p.m." and "9:30 AM" as the bar reads a time: "19:00" and "09:30". */
function clockTimes(text: string): string {
	return text
		.replace(
			/(^|\s)(\d{1,2})(?:[:.](\d{2}))?\s?([ap])\.?\s?m\.?(?=[\s,;!?]|$)/gi,
			(all: string, lead: string, h: string, min: string | undefined, half: string) => {
				const hour = Number(h);
				if (hour < 1 || hour > 12 || Number(min ?? 0) > 59) return all;
				const pm = half.toLowerCase() === 'p';
				return `${lead}${two((hour % 12) + (pm ? 12 : 0))}:${min ?? '00'}`;
			}
		)
		.replace(/(^|\s)noon(?=[\s,;.!?]|$)/gi, '$112:00')
		.replace(/(^|\s)midnight(?=[\s,;.!?]|$)/gi, '$100:00');
}

/** "10 minutes" and "an hour" as the bar reads an estimate: "10m" and "1h". */
function estimates(text: string): string {
	return text
		.replace(/(^|\s)(?:an|one|1) hour and a half(?=[\s,;.!?]|$)/gi, '$190m')
		.replace(/(^|\s)half an hour(?=[\s,;.!?]|$)/gi, '$130m')
		.replace(/(^|\s)(?:an|one) hour(?=[\s,;.!?]|$)/gi, '$11h')
		.replace(/(^|\s)(\d{1,3})\s?(?:minutes?|mins?)(?=[\s,;.!?]|$)/gi, '$1$2m')
		.replace(/(^|\s)(\d{1,2})\s?(?:hours?|hrs?)(?=[\s,;.!?]|$)/gi, '$1$2h');
}

/** Takes out the small words that are said before a day, a time or an estimate, and are never typed. */
function linkWords(text: string): string {
	const end = '(?=[\\s,;.!?]|$)';
	return text
		.replace(new RegExp(`(^|\\s)(?:due\\s+)?(?:on|by|this)\\s+(?=${DAY_WORD}${end})`, 'gi'), '$1')
		.replace(new RegExp(`(^|\\s)due\\s+(?=${DAY_WORD}${end})`, 'gi'), '$1')
		.replace(new RegExp(`(^|\\s)(?:at|by)\\s+(?=${CLOCK}${end})`, 'gi'), '$1')
		.replace(new RegExp(`(^|\\s)for\\s+(?=${ESTIMATE}${end})`, 'gi'), '$1')
		.replace(new RegExp(`\\s*[,;]\\s+(?=(?:${DAY_WORD}|${CLOCK}|${ESTIMATE})${end})`, 'gi'), ' ');
}

/** One line that begins with a capital and has no full stop of a sentence at its end. */
function tidy(text: string): string {
	let t = text.replace(/\s+/g, ' ').trim();
	// "p.m." keeps its stop: it is part of the word.
	if (!/(?:^|\s)\p{L}\.\p{L}\.$/u.test(t)) t = t.replace(/[.。!,;:]+$/u, '');
	return t ? t[0].toUpperCase() + t.slice(1) : '';
}

export function readSpoken(words: string, known: Known = {}): Spoken {
	const t = words.replace(/\s+/g, ' ').trim();
	if (!t) return { typed: '', plain: '', command: null };

	let command: string | null = null;
	let body = t;

	const slash = /^(?:(?:forward\s+)?slash(?![\p{L}\p{N}])[\s,.:;-]*|\/\s*)(.*)$/iu.exec(t);
	if (slash) {
		const hit = commandAt(slash[1]);
		const word = /^(\S+)\s*(.*)$/.exec(slash[1]);
		const typedWord = word ? '/' + word[1].toLowerCase().replace(/[.,:;]+$/, '') : '';
		if (hit) {
			command = hit.command;
			body = hit.rest;
		} else if (
			word &&
			(kindForCommand(typedWord) || ['/l', '/log', '/start'].includes(typedWord))
		) {
			// A short form that was heard as it is typed, such as "/t".
			command = typedWord;
			body = word[2];
		}
	} else {
		const grocery =
			/^(?:please\s+)?(?:add|put)\s+(.+?)\s+(?:to|on)\s+(?:the\s+|my\s+)?(?:grocery|groceries|shopping)(?:\s+list)?[.!]?$/i.exec(
				t
			);
		const remind = /^(?:please\s+)?(?:remind me|reminder|remember) to\s+(?=\S)/i.exec(t);
		const lead =
			/^(?:please\s+)?(?:(?:add|make|create)\s+(?:(?:a|an|another)\s+)?(?:new\s+)?|new\s+)/i.exec(
				t
			);
		const hit = commandAt(lead ? t.slice(lead[0].length) : t);
		if (grocery) {
			command = '/grocery';
			body = grocery[1];
		} else if (remind) {
			command = '/to-do';
			body = t.slice(remind[0].length);
		} else if (hit && BARE.has(hit.command) && hit.rest) {
			command = hit.command;
			// "add a to-do to call the bank", "new note that the door code is 4321".
			body = lead ? hit.rest.replace(/^(?:to|that|called|saying|for)\s+(?=\S)/i, '') : hit.rest;
		}
	}

	// A command with nothing after it has only its own words to keep.
	const plain = tidy(signs(body, known, false)) || tidy(t);
	if (!command) return { typed: plain, plain, command: null };

	let made = signs(body, known, command === '/to-do');
	if (TIMED.has(command)) made = linkWords(estimates(clockTimes(made)));
	else if (command === '/log' || command === '/l') made = clockTimes(made);
	made = tidy(made);
	return { typed: made ? `${command} ${made}` : command, plain, command };
}
