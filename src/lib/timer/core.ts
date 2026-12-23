// The rules of the timer, as pure functions. No clock and no database in here:
// the time "now" is always given, so the rules can be tested and a slow tab cannot bend them.

export type TimerMode = 'pomodoro' | 'stopwatch';
export type Phase = 'focus' | 'break';

export interface TimerSettings {
	focusMin: number;
	breakMin: number;
	/** The long break, after the fourth block. */
	longMin: number;
	bell: boolean;
	/** Start the break by itself when a focus block ends. */
	autoBreak: boolean;
	/** Start the next focus block by itself when a break ends. */
	autoFocus: boolean;
	/** The kind of timer that was chosen last. A timer started from a row is of this kind. */
	mode: TimerMode;
}

export const DEFAULT_SETTINGS: TimerSettings = {
	focusMin: 25,
	breakMin: 5,
	longMin: 15,
	bell: true,
	autoBreak: true,
	autoFocus: false,
	mode: 'pomodoro'
};

export const BLOCKS = 4;

/** Where the timer is. It is kept while the timer is paused, and cleared when it is stopped. */
export interface Cursor {
	/** The to-do being timed. Null for time that is on no to-do yet: it can be put on one later. */
	itemId: string | null;
	mode: TimerMode;
	phase: Phase;
	/** The pomodoro block, 1 to 4. */
	block: number;
	/** Time of this block that is in sessions which have ended, in milliseconds. */
	spentMs: number;
}

/** How long the current block is, in milliseconds. */
export function blockMs(c: Pick<Cursor, 'phase' | 'block'>, s: TimerSettings): number {
	const min = c.phase === 'focus' ? s.focusMin : c.block >= BLOCKS ? s.longMin : s.breakMin;
	return Math.max(1, min) * 60_000;
}

/** Time in this block so far. `runningSince` is when the session that is running started, or null. */
export function elapsedMs(c: Cursor, runningSince: number | null, now: number): number {
	return c.spentMs + (runningSince === null ? 0 : Math.max(0, now - runningSince));
}

/** Time left in a pomodoro block. Never below zero. */
export function remainingMs(
	c: Cursor,
	s: TimerSettings,
	runningSince: number | null,
	now: number
): number {
	return Math.max(0, blockMs(c, s) - elapsedMs(c, runningSince, now));
}

/** When the running session of a pomodoro block is over: its start plus what was left then. */
export function endsAt(c: Cursor, s: TimerSettings, runningSince: number): number {
	return runningSince + Math.max(0, blockMs(c, s) - c.spentMs);
}

/** What comes after the current block: the break after a focus block, the next focus block after a break. */
export function nextBlock(c: Cursor): Cursor {
	return c.phase === 'focus'
		? { ...c, phase: 'break', spentMs: 0 }
		: { ...c, phase: 'focus', block: (c.block % BLOCKS) + 1, spentMs: 0 };
}

/**
 * How long after the end of a block the next focus block may still start by itself.
 * Later than that, nobody is at the desk: the timer waits for a click.
 */
export const LATE_MS = 2 * 60_000;

/**
 * True when the block that comes next starts by itself. `end` is when the block before it
 * was over, and `now` is when that was noticed. A break starts however late it is noticed
 * (being away is a break). A focus block does not: a tab that slept for hours must not
 * make up hours of work.
 */
export function startsItself(
	next: Pick<Cursor, 'phase'>,
	s: TimerSettings,
	end: number,
	now: number
): boolean {
	if (next.phase === 'break') return s.autoBreak;
	return s.autoFocus && now - end <= LATE_MS;
}

/**
 * Runs jobs one after another, in the order they were asked for. Two quick clicks on Start
 * must not both read "nothing is running" and both start a session.
 * A job that fails is told to `onError`, and the jobs after it still run.
 */
export function makeQueue(
	onError: (e: unknown) => void
): <T>(job: () => Promise<T>) => Promise<T | undefined> {
	let last: Promise<unknown> = Promise.resolve();
	return <T>(job: () => Promise<T>) => {
		const next = last.then(job).catch((e) => {
			onError(e);
			return undefined;
		});
		last = next;
		return next;
	};
}

const two = (n: number) => String(n).padStart(2, '0');

/** "18:24", or "1:02:05" from an hour up. */
export function clockText(ms: number): string {
	const t = Math.max(0, Math.floor(ms / 1000));
	const h = Math.floor(t / 3600);
	const m = Math.floor((t % 3600) / 60);
	return (h ? `${h}:${two(m)}` : two(m)) + ':' + two(t % 60);
}

/** Whole minutes of a length of time, rounded down. */
export const wholeMin = (ms: number): number => Math.floor(ms / 60_000);

/** "focus · block 2 of 4", "break", "long break", "stopwatch". */
export function phaseText(c: Cursor): string {
	if (c.mode === 'stopwatch') return 'stopwatch';
	if (c.phase === 'focus') return `focus · block ${c.block} of ${BLOCKS}`;
	return c.block >= BLOCKS ? 'long break' : 'break';
}
