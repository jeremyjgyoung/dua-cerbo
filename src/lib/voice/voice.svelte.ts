// Listening: records the sound and asks the browser for the words, both at once.
// The recording is what is kept for sure. The words are a help on top of it:
// a browser with no speech recognition, or one that is offline, still gives a recording.
//
// Kept outside the bar's component, as the bar's text is, so it survives moving between screens.
// Stopping saves at once: there is nothing to confirm. Words that begin with a kind ("slash note",
// "to do", "remind me to") do what the same words typed in the bar would do. Everything else, and
// a command that cannot be done, goes to the inbox with its recording.

import { actions } from '#lib/actions.js';
import { parseBar } from '#lib/bar/parse.js';
import { runBar } from '#lib/bar/run.js';
import { bar } from '#lib/bar/state.svelte.js';
import { PROJECT_CHOICES_SQL } from '#lib/data/projects.js';
import { TAGS_FIND_SQL } from '#lib/data/search.js';
import { lengthText } from '#lib/data/voice.js';
import { db } from '#lib/db/index.js';
import { clock } from '#lib/utils/clock.svelte.js';
import { readSpoken, type Known } from './spoken';

export type VoicePhase = 'idle' | 'starting' | 'listening' | 'keeping';

/** The part of the browser's speech recognition that is used here. */
interface Recognizer {
	continuous: boolean;
	interimResults: boolean;
	lang: string;
	onresult:
		| ((e: {
				results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }>;
		  }) => void)
		| null;
	onerror: ((e: { error: string }) => void) | null;
	onend: (() => void) | null;
	start(): void;
	stop(): void;
	abort(): void;
}

/** A press shorter than this, with nothing heard, is a slip of the finger. */
const SLIP_MS = 300;
/** An open microphone that was forgotten stops by itself, and what it heard is kept. */
const MAX_MS = 5 * 60_000;
/** How long to wait for the last words after the microphone is closed. */
const LAST_WORDS_MS = 1500;
/** Errors after which asking again would only fail again. */
const NO_WORDS = ['network', 'not-allowed', 'service-not-allowed', 'language-not-supported'];
const MIMES = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm'];

let phase = $state<VoicePhase>('idle');
/** Words that are settled, and words that may still change as more is heard. */
let said = $state('');
let hearing = $state('');
let elapsed = $state(0);
/** True when this browser gives no words, so only the sound is being kept. */
let wordless = $state(false);
/** The tags, people and projects there are, so that spoken words can be matched to them. */
let known = $state.raw<Known>({});

let stream: MediaStream | null = null;
let recorder: MediaRecorder | null = null;
let chunks: Blob[] = [];
let recognizer: Recognizer | null = null;
/** Words from before the recognition last stopped by itself and was started again. */
let before = '';
let startedAt = 0;
let ticker: ReturnType<typeof setInterval> | null = null;
let recognitionDone: (() => void) | null = null;

/** Read once when the microphone opens. Without it the words are still read, only less exactly. */
async function loadKnown(): Promise<void> {
	try {
		const [tags, people, projects] = await Promise.all([
			db().query<{ name: string }>(TAGS_FIND_SQL, ['%', 500]),
			db().query<{ handle: string }>('SELECT handle FROM people WHERE deleted_at IS NULL'),
			db().query<{ title: string }>(PROJECT_CHOICES_SQL)
		]);
		known = {
			tags: tags.map((t) => t.name.toLowerCase()),
			people: people.map((p) => p.handle.toLowerCase()),
			projects: projects.map((p) => p.title)
		};
	} catch {
		known = {};
	}
}

function recognizerClass(): (new () => Recognizer) | null {
	if (typeof window === 'undefined') return null;
	const w = window as unknown as {
		SpeechRecognition?: new () => Recognizer;
		webkitSpeechRecognition?: new () => Recognizer;
	};
	return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

function canRecord(): boolean {
	return (
		typeof navigator !== 'undefined' &&
		!!navigator.mediaDevices?.getUserMedia &&
		typeof MediaRecorder !== 'undefined'
	);
}

function startWords(): void {
	const Rec = recognizerClass();
	if (!Rec) {
		wordless = true;
		return;
	}
	const rec = new Rec();
	rec.continuous = true;
	rec.interimResults = true;
	rec.lang = navigator.language || 'en-US';
	let fatal = false;
	rec.onresult = (e) => {
		let settled = '';
		let open = '';
		for (let i = 0; i < e.results.length; i++) {
			const r = e.results[i];
			if (r.isFinal) settled += r[0].transcript + ' ';
			else open += r[0].transcript + ' ';
		}
		said = `${before} ${settled}`.replace(/\s+/g, ' ').trim();
		hearing = open.replace(/\s+/g, ' ').trim();
	};
	rec.onerror = (e) => {
		if (NO_WORDS.includes(e.error)) fatal = true;
	};
	rec.onend = () => {
		if (recognizer !== rec) return;
		recognizer = null;
		// What was still open when it stopped is all that will come of it.
		before = `${said} ${hearing}`.replace(/\s+/g, ' ').trim();
		said = before;
		hearing = '';
		if (phase === 'listening' && !fatal) {
			// The browser stops by itself after a silence. Listening goes on until the person stops it.
			setTimeout(() => {
				if (phase === 'listening' && !recognizer) startWords();
			}, 250);
		} else {
			if (fatal) wordless = true;
			recognitionDone?.();
		}
	};
	try {
		rec.start();
		recognizer = rec;
	} catch {
		wordless = true;
	}
}

/** Closes the recognition and waits a moment for its last words. */
function stopWords(): Promise<void> {
	const rec = recognizer;
	if (!rec) return Promise.resolve();
	return new Promise((resolve) => {
		const timeout = setTimeout(done, LAST_WORDS_MS);
		function done() {
			clearTimeout(timeout);
			recognitionDone = null;
			resolve();
		}
		recognitionDone = done;
		try {
			rec.stop();
		} catch {
			done();
		}
	});
}

function stopRecorder(): Promise<Blob | null> {
	const r = recorder;
	if (!r || r.state === 'inactive') return Promise.resolve(null);
	return new Promise((resolve) => {
		r.onstop = () => resolve(new Blob(chunks, { type: r.mimeType || 'audio/webm' }));
		r.onerror = () => resolve(null);
		r.stop();
	});
}

/** Lets go of the microphone and clears everything for the next time. */
function letGo(): void {
	if (ticker) clearInterval(ticker);
	ticker = null;
	stream?.getTracks().forEach((t) => t.stop());
	stream = null;
	recorder = null;
	chunks = [];
	if (recognizer) {
		const rec = recognizer;
		recognizer = null;
		try {
			rec.abort();
		} catch {
			// It had already stopped.
		}
	}
	recognitionDone = null;
	before = '';
	said = '';
	hearing = '';
	known = {};
	elapsed = 0;
	wordless = false;
	phase = 'idle';
}

export const voice = {
	get phase(): VoicePhase {
		return phase;
	},
	/** True from the first press until what was said has been kept or thrown away. */
	get on(): boolean {
		return phase !== 'idle';
	},
	get said(): string {
		return said;
	},
	get hearing(): string {
		return hearing;
	},
	/** How long it has been listening, in milliseconds. */
	get elapsed(): number {
		return elapsed;
	},
	get wordless(): boolean {
		return wordless;
	},
	/** The words so far as they would have been typed in the bar: "/note Buy stamps #post". */
	get typed(): string {
		return readSpoken(`${said} ${hearing}`, known).typed;
	},
	/** The command heard at the start of the words so far, such as "/note", or null. */
	get command(): string | null {
		return readSpoken(`${said} ${hearing}`, known).command;
	},
	/** False in a browser that cannot record. The talk button is not shown there. */
	get can(): boolean {
		return canRecord();
	},

	/** Opens the microphone. The browser may first ask the person to allow it. */
	async start(): Promise<void> {
		if (phase !== 'idle' || !canRecord()) return;
		phase = 'starting';
		bar.note = null;
		let got: MediaStream;
		try {
			got = await navigator.mediaDevices.getUserMedia({ audio: true });
		} catch (err) {
			phase = 'idle';
			const name = err instanceof Error ? err.name : '';
			bar.note = {
				text:
					name === 'NotAllowedError' || name === 'SecurityError'
						? 'the microphone is blocked for this site: allow it in the browser to talk'
						: 'no microphone was found',
				area: 'inbox'
			};
			return;
		}
		// It was thrown away while the browser was still asking.
		if (phase !== 'starting') {
			got.getTracks().forEach((t) => t.stop());
			return;
		}
		stream = got;
		void loadKnown();
		const mime = MIMES.find((m) => MediaRecorder.isTypeSupported(m));
		try {
			recorder = new MediaRecorder(got, mime ? { mimeType: mime } : undefined);
			chunks = [];
			recorder.ondataavailable = (e) => {
				if (e.data.size) chunks.push(e.data);
			};
			recorder.start();
		} catch {
			recorder = null;
		}
		startWords();
		startedAt = Date.now();
		elapsed = 0;
		ticker = setInterval(() => {
			elapsed = Date.now() - startedAt;
			if (elapsed >= MAX_MS) void voice.keep();
		}, 250);
		phase = 'listening';
	},

	/** Stops, and keeps what was said: as what its words ask for, or else in the inbox. */
	async keep(): Promise<void> {
		if (phase !== 'listening') return;
		phase = 'keeping';
		const durationMs = Date.now() - startedAt;
		if (ticker) clearInterval(ticker);
		ticker = null;
		const [blob] = await Promise.all([stopRecorder(), stopWords()]);
		const spoken = readSpoken(`${said} ${hearing}`, known);
		const words = spoken.plain;
		const mime = blob?.type || 'audio/webm';
		const audio = blob && blob.size ? new Uint8Array(await blob.arrayBuffer()) : null;
		letGo();

		if (!words && (!audio || durationMs < SLIP_MS)) {
			bar.note = { text: 'nothing was heard, so nothing was kept', area: 'inbox' };
			return;
		}
		// A kind was said first: the words do what they would do typed in the bar.
		let why = '';
		if (spoken.command) {
			try {
				const ran = await runBar(parseBar(spoken.typed, clock.today), { today: clock.today });
				if (ran.done) {
					bar.note = ran.note ?? { text: `done: ${spoken.typed}`, area: 'inbox' };
					return;
				}
				why = ran.why ?? '';
			} catch {
				why = 'it could not be saved that way';
			}
		}
		try {
			await actions.addHeard({ words, audio, mime, durationMs });
			bar.note = {
				text: !words
					? `kept in the inbox: a recording of ${lengthText(durationMs)}, with no words yet`
					: why
						? `kept in the inbox, because ${why}: ${words}`
						: `kept in the inbox: ${words}`,
				area: 'inbox'
			};
		} catch {
			bar.note = { text: 'it could not be kept: saving it failed', area: 'inbox' };
		}
	},

	/** Stops, and keeps nothing. */
	drop(): void {
		if (phase === 'idle' || phase === 'keeping') return;
		letGo();
		bar.note = { text: 'thrown away: nothing was kept', area: 'inbox' };
	}
};
