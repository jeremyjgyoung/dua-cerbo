// The timer on screen. It is worked out from what is stored (the session that is running and the
// timer's place), so a reload or a second look after an hour shows the right time.
// It ticks once a second, and only while a session is running.

import {
	RUNNING_SQL,
	TRACKED_SQL,
	addManualTime,
	finishBlockIfOver,
	getCursor,
	getSettings,
	nextTimerBlock,
	pauseTimer,
	restartBlock,
	resumeTimer,
	setSettings,
	setTimerMode,
	startTimer,
	stopTimer,
	stopTimerIfGone,
	type SessionRow,
	type TrackedRow
} from '#lib/data/time.js';
import { db, device } from '#lib/db/index.js';
import {
	DEFAULT_SETTINGS,
	blockMs,
	elapsedMs,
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
let tracked = $state.raw(new Map<string, TrackedRow>());
let now = $state(Date.now());
/** What to tell the user when the timer could not do what was asked. */
let error = $state<string | null>(null);

let interval: ReturnType<typeof setInterval> | null = null;
let unsubscribe: (() => void) | null = null;
let busy = false;
let loads = 0;
let audio: AudioContext | null = null;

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
	const names = nextCursor
		? await d.query<{ title: string }>(
				'SELECT title FROM items WHERE id = ? AND deleted_at IS NULL',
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
	title = names[0]?.title ?? '';
	tracked = new Map(rows.map((r) => [r.item_id, r]));
	now = Date.now();
	if (running && !interval) interval = setInterval(() => void tick(), 1000);
	if (!running && interval) {
		clearInterval(interval);
		interval = null;
	}
}

async function tick(): Promise<void> {
	now = Date.now();
	if (busy || !cursor || !running || cursor.mode !== 'pomodoro') return;
	if (remainingMs(cursor, settings, running.started_at, now) > 0) return;
	busy = true;
	try {
		const ended = await run(() => finishBlockIfOver(db(), device(), now));
		if (ended && settings.bell) ring();
	} finally {
		busy = false;
	}
}

/** A browser plays sound only after a click on the page. Starting the timer is that click. */
function unlockSound(): void {
	try {
		audio ??= new AudioContext();
		void audio.resume();
	} catch {
		audio = null;
	}
}

/** A soft bell: one short tone that fades. */
function ring(): void {
	if (!audio) return;
	const t = audio.currentTime;
	const tone = audio.createOscillator();
	const gain = audio.createGain();
	tone.type = 'sine';
	tone.frequency.value = 660;
	gain.gain.setValueAtTime(0.0001, t);
	gain.gain.exponentialRampToValueAtTime(0.2, t + 0.02);
	gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
	tone.connect(gain).connect(audio.destination);
	tone.start(t);
	tone.stop(t + 1.25);
}

const onVisible = () => {
	if (document.visibilityState === 'visible') void tick();
};

export const timer = {
	/** Call when the database is open. Calling it again, after the database was opened anew, is fine. */
	init(): void {
		unsubscribe?.();
		unsubscribe = db().subscribe(['time_sessions', 'meta', 'items', 'todos'], () => void load());
		document.removeEventListener('visibilitychange', onVisible);
		document.addEventListener('visibilitychange', onVisible);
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
	/** The time tracked on a to-do, with the session that is running, in milliseconds. */
	trackedMs(itemId: string): number {
		const closed = tracked.get(itemId)?.ms ?? 0;
		return closed + (running?.item_id === itemId ? Math.max(0, now - running.started_at) : 0);
	},
	blocksOf: (itemId: string): number => tracked.get(itemId)?.blocks ?? 0,

	start(itemId: string, mode?: TimerMode) {
		unlockSound();
		return run(() => startTimer(db(), device(), itemId, mode));
	},
	pause: () => run(() => pauseTimer(db(), device())),
	resume() {
		unlockSound();
		return run(() => resumeTimer(db(), device()));
	},
	stop: () => run(() => stopTimer(db(), device())),
	/** Goes to the break, or to the next focus block, and starts it. */
	next: () => run(() => nextTimerBlock(db(), device(), true)),
	restart: () => run(() => restartBlock(db(), device())),
	setMode: (mode: TimerMode) => run(() => setTimerMode(db(), device(), mode)),
	setSettings: (patch: Partial<TimerSettings>) => run(() => setSettings(db(), device(), patch)),
	addManual: (itemId: string, minutes: number) =>
		run(() => addManualTime(db(), device(), itemId, minutes))
};
