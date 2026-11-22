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
}

export const DEFAULT_SETTINGS: TimerSettings = {
	focusMin: 25,
	breakMin: 5,
	longMin: 15,
	bell: true,
	autoBreak: true,
	autoFocus: false
};

export const BLOCKS = 4;

/** Where the timer is. It is kept while the timer is paused, and cleared when it is stopped. */
export interface Cursor {
	/** The to-do being timed. */
	itemId: string;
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
