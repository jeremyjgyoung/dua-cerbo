// The timer on screen. It is worked out from what is stored (the session that is running and the
// timer's place), so a reload or a second look after an hour shows the right time.
// It ticks once a second, and only while a session is running.

import {
	RUNNING_SQL,
	TRACKED_SQL,
	addManualTime,
	discardTimer,
	finishBlockIfOver,
	getCursor,
	getSettings,
	nextTimerBlock,
	pauseTimer,
	removeSession,
	restartBlock,
	resumeTimer,
	setSettings,
	setTimerMode,
	putOnTodo,
	startTimer,
	stopTimer,
	stopTimerIfGone,
	type SessionRow,
	type TrackedRow
} from '#lib/data/time.js';
import { db, device } from '#lib/db/index.js';
import { OPEN_SPACE } from '#lib/db/tx.js';
import {
	DEFAULT_SETTINGS,
	blockMs,
	elapsedMs,
	endsAt,
	makeQueue,
	remainingMs,
	type Cursor,
	type TimerMode,
	type TimerSettings
} from './core';

let cursor = $state.raw<Cursor | null>(null);
let settings = $state.raw<TimerSettings>(DEFAULT_SETTINGS);
let running = $state.raw<SessionRow | null>(null);
let title = $state('');
/** The space the to-do is in, when that is not the space that is open. */
let elsewhere = $state.raw<{ id: string; name: string } | null>(null);
let tracked = $state.raw(new Map<string, TrackedRow>());
let now = $state(Date.now());
/** What to tell the user when the timer could not do what was asked. */
let error = $state<string | null>(null);

let interval: ReturnType<typeof setInterval> | null = null;
let unsubscribe: (() => void) | null = null;
let busy = false;
let loads = 0;
let audio: AudioContext | null = null;
/** The bell that is waiting to ring: which block end it is for, and when on the sound clock. */
let bell: { key: string; end: number; at: number; tone: OscillatorNode } | null = null;

/** Every change to the timer goes through here, one at a time. */
const run = makeQueue((e) => {
	console.error(e);
	error = 'The timer could not do that. Try again.';
});

async function load(): Promise<void> {
	const d = db();
	const mine = ++loads;
	// The to-do was ticked or deleted, by itself or with the ones around it: the timer stops.
	// That is a write, and the write brings this function back.
	if (await run(() => stopTimerIfGone(d, device()))) return;
	const nextCursor = await getCursor(d);
	const rows = await d.query<TrackedRow>(TRACKED_SQL);
	const names = nextCursor?.itemId
		? // The timer goes on when another space is opened, so the to-do is looked for in all of them.
			await d.query<{ title: string; space_id: string; space: string; here: number }>(
				`SELECT i.title, i.space_id, s.name AS space, (i.space_id = ${OPEN_SPACE}) AS here
				FROM all_items i JOIN spaces s ON s.id = i.space_id
				WHERE i.id = ? AND i.deleted_at IS NULL`,
				[nextCursor.itemId]
			)
		: [];
	const nextSettings = await getSettings(d);
	const nextRunning = (await d.query<SessionRow>(RUNNING_SQL))[0] ?? null;
	// A newer look at the data has started since: its answer is the one to show.
	if (mine !== loads) return;
	settings = nextSettings;
	running = nextRunning;
	cursor = nextCursor;
	title = names[0]?.title ?? (nextCursor && nextCursor.itemId === null ? 'No to-do yet' : '');
	elsewhere = names[0] && !names[0].here ? { id: names[0].space_id, name: names[0].space } : null;
	tracked = new Map(rows.map((r) => [r.item_id, r]));
	now = Date.now();
	if (running && !interval) interval = setInterval(() => void tick(), 1000);
	if (!running && interval) {
		clearInterval(interval);
		interval = null;
	}
	scheduleBell();
}

async function tick(): Promise<void> {
	now = Date.now();
	// The sound clock stands still while the computer sleeps. If the bell has slipped, set it again.
	if (bell && audio && Math.abs(bell.end - now - (bell.at - audio.currentTime) * 1000) > 500) {
		scheduleBell(true);
	}
	if (busy || !cursor || !running || cursor.mode !== 'pomodoro') return;
	if (remainingMs(cursor, settings, running.started_at, now) > 0) return;
	busy = true;
	try {
		await run(() => finishBlockIfOver(db(), device(), now));
	} finally {
		busy = false;
	}
}

/**
 * A browser plays sound only after a click or a key press on the page. Any one will do:
 * after a reload with the timer running, the first click anywhere brings the bell back.
 */
function unlockSound(): void {
	try {
		audio ??= new AudioContext();
		if (audio.state === 'running') return;
		void audio.resume().then(() => scheduleBell(true));
	} catch {
		audio = null;
	}
}

/**
 * Sets the bell for the end of the block that is running. It is set on the sound clock, not
 * rung from the tick: a tab in the background ticks late, and the bell must not.
 * It is set again whenever the timer changes (a pause, a resume, other lengths).
 */
function scheduleBell(again = false): void {
	const end =
		audio?.state === 'running' && settings.bell && cursor?.mode === 'pomodoro' && running
			? endsAt(cursor, settings, running.started_at)
			: null;
	const key = end === null ? '' : `${running!.id}:${end}`;
	if (!again && (bell?.key ?? '') === key) return;
	if (bell && audio) {
		// A bell that is ringing now rings to its end. One that is still to come is taken back.
		if (audio.currentTime < bell.at) {
			try {
				bell.tone.stop();
			} catch {
				// It was stopped already.
			}
			bell.tone.disconnect();
		}
		bell = null;
	}
	if (end === null || !audio) return;
	const wait = (end - Date.now()) / 1000;
	// The end has passed (the computer slept through it): no bell for a block that is long over.
	if (wait < 0) return;
	const at = audio.currentTime + wait;
	// A soft bell: one short tone that fades.
	const tone = audio.createOscillator();
	const gain = audio.createGain();
	tone.type = 'sine';
	tone.frequency.value = 660;
	gain.gain.setValueAtTime(0.0001, at);
	gain.gain.exponentialRampToValueAtTime(0.2, at + 0.02);
	gain.gain.exponentialRampToValueAtTime(0.0001, at + 1.2);
	tone.connect(gain).connect(audio.destination);
	tone.start(at);
	tone.stop(at + 1.25);
	bell = { key, end, at, tone };
}

const onVisible = () => {
	if (document.visibilityState === 'visible') void tick();
};
const onGesture = () => unlockSound();

export const timer = {
	/** Call when the database is open. Calling it again, after the database was opened anew, is fine. */
	init(): void {
		unsubscribe?.();
		unsubscribe = db().subscribe(['time_sessions', 'meta', 'items', 'todos'], () => void load());
		document.removeEventListener('visibilitychange', onVisible);
		document.addEventListener('visibilitychange', onVisible);
		for (const type of ['pointerdown', 'keydown'] as const) {
			document.removeEventListener(type, onGesture, true);
			document.addEventListener(type, onGesture, true);
		}
		void load();
	},
	/** Where the timer is, or null when no timer is set on a to-do. */
	get cursor() {
		return cursor;
	},
	get settings() {
		return settings;
	},
	get running() {
		return running !== null;
	},
	/** A line to show when a click on the timer failed, or null. */
	get error() {
		return error;
	},
	dismissError() {
		error = null;
	},
	/** The title of the to-do being timed. */
	get title() {
		return title;
	},
	/** The space of the to-do being timed, when it is not the space that is open. Otherwise null. */
	get elsewhere() {
		return elsewhere;
	},
	/** Milliseconds left in the pomodoro block. */
	get remaining() {
		return cursor ? remainingMs(cursor, settings, running?.started_at ?? null, now) : 0;
	},
	/** Milliseconds spent in this block, or on the stopwatch. */
	get elapsed() {
		return cursor ? elapsedMs(cursor, running?.started_at ?? null, now) : 0;
	},
	/** How far the current block is, from 0 to 100. */
	get percent() {
		if (!cursor || cursor.mode !== 'pomodoro') return 0;
		return Math.min(100, Math.round((this.elapsed / blockMs(cursor, settings)) * 100));
	},
	/** True while this to-do is being timed (not during its breaks). */
	isTiming(itemId: string): boolean {
		return running !== null && running.item_id === itemId;
	},
	/** True when the timer is set on this to-do: running, on a break from it, or paused. */
	isOn(itemId: string): boolean {
		return cursor?.itemId === itemId;
	},
	/** True when the timer is on this to-do and the clock is going, in a block or in a break. */
	isGoing(itemId: string): boolean {
		return cursor?.itemId === itemId && running !== null;
	},
	/**
	 * The one button on a to-do: pauses its timer if it is going, goes on if it is paused,
	 * and starts the timer on it otherwise.
	 */
	toggle(itemId: string) {
		if (cursor?.itemId !== itemId) return this.start(itemId);
		return running ? this.pause() : this.resume();
	},
	/** The time tracked on a to-do, with the session that is running, in milliseconds. */
	trackedMs(itemId: string): number {
		const closed = tracked.get(itemId)?.ms ?? 0;
		return closed + (running?.item_id === itemId ? Math.max(0, now - running.started_at) : 0);
	},

	start: (itemId: string, mode?: TimerMode) => run(() => startTimer(db(), device(), itemId, mode)),
	/** Starts the timer on no to-do. The time can be put on a to-do afterwards. */
	startFree: (mode?: TimerMode) => run(() => startTimer(db(), device(), null, mode)),
	/** Puts time that is on no to-do onto a to-do: one session, or all of it. */
	putOnTodo: (itemId: string, sessionId?: string) =>
		run(() => putOnTodo(db(), device(), itemId, sessionId)),
	pause: () => run(() => pauseTimer(db(), device())),
	resume: () => run(() => resumeTimer(db(), device())),
	stop: () => run(() => stopTimer(db(), device())),
	/** Stops, and throws away the time since Start or Resume was pressed last. */
	discard: () => run(() => discardTimer(db(), device())),
	/** Takes away a session that has ended. */
	removeSession: (id: string) => run(() => removeSession(db(), device(), id)),
	/** Goes to the break, or to the next focus block, and starts it. */
	next: () => run(() => nextTimerBlock(db(), device(), true)),
	restart: () => run(() => restartBlock(db(), device())),
	setMode: (mode: TimerMode) => run(() => setTimerMode(db(), device(), mode)),
	setSettings: (patch: Partial<TimerSettings>) => run(() => setSettings(db(), device(), patch)),
	addManual: (itemId: string, minutes: number) =>
		run(() => addManualTime(db(), device(), itemId, minutes))
};
