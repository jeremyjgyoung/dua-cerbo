<script lang="ts">
	// The habit tracker: one row for each habit, one square for each day, five weeks.
	// A square on a due day is a button: it steps through done, skipped and not done.
	import { actions } from '#lib/actions.js';
	import { shareDone, windowStates, type HabitView } from '#lib/data/habit-view.js';
	import type { DayState } from '#lib/data/habits.js';
	import {
		addDays,
		dayOfMonth,
		monthShort,
		shortDay,
		weekNumber,
		type Day
	} from '#lib/utils/dates.js';

	let {
		habits,
		from,
		today,
		selectedId,
		hrefFor
	}: {
		habits: HabitView[];
		/** The Monday that the grid starts on. */
		from: Day;
		today: Day;
		selectedId: string | null;
		hrefFor: (id: string) => string;
	} = $props();

	const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
	const WORDS: Record<DayState, string> = {
		done: 'done',
		missed: 'missed',
		skipped: 'skipped',
		open: 'not done yet',
		notdue: 'not due',
		later: 'later'
	};

	const weeks = $derived(
		[0, 1, 2, 3, 4].map((w) => {
			const start = addDays(from, w * 7);
			return {
				start,
				label: `W${weekNumber(start)} · ${dayOfMonth(start)} ${monthShort(start)}`,
				current: addDays(start, 6) >= today && start <= today,
				days: [0, 1, 2, 3, 4, 5, 6].map((d) => addDays(start, d))
			};
		})
	);

	const rows = $derived(
		habits.map((h) => {
			const states = windowStates(h, from, addDays(from, 34));
			return {
				habit: h,
				weeks: [0, 1, 2, 3, 4].map((w) => states.slice(w * 7, w * 7 + 7)),
				rate: shareDone(states.map((s) => s.state))
			};
		})
	);

	function step(habitId: string, day: Day, state: DayState) {
		const next = state === 'done' ? 'skipped' : state === 'skipped' ? 'open' : 'done';
		void actions.setHabitDay(habitId, day, next);
	}
</script>

<div class="scroll">
	<div class="grid">
		<div class="line head mono" aria-hidden="true">
			<span class="name">HABIT</span>
			<div class="weeks">
				{#each weeks as w (w.start)}
					<div class="week-head">
						<div class:current={w.current}>{w.label}</div>
						<div class="cells letters">
							{#each w.days as d, i (d)}<span class:today={d === today}>{LETTERS[i]}</span>{/each}
						</div>
					</div>
				{/each}
			</div>
			<span class="streak">STREAK</span>
			<span class="rate">DONE</span>
		</div>

		{#each rows as r (r.habit.id)}
			<div class="line" class:selected={r.habit.id === selectedId}>
				<a
					class="name"
					href={hrefFor(r.habit.id)}
					aria-current={r.habit.id === selectedId ? 'true' : undefined}
				>
					<span class="title">{r.habit.title}</span>
					<span class="plan mono">{r.habit.plan}</span>
				</a>
				<div class="weeks">
					{#each r.weeks as week, w (w)}
						<div class="cells">
							{#each week as c (c.day)}
								{#if c.state === 'notdue' || c.state === 'later'}
									<span
										class="cell {c.state}"
										class:today={c.day === today}
										title="{shortDay(c.day)}: {WORDS[c.state]}"
									></span>
								{:else}
									<button
										type="button"
										class="cell {c.state}"
										class:today={c.day === today}
										title="{shortDay(c.day)}: {WORDS[c.state]}"
										aria-label="{r.habit.title}, {shortDay(c.day)} {monthShort(c.day)}: {WORDS[
											c.state
										]}. Press to change."
										onclick={() => step(r.habit.id, c.day, c.state)}
									></button>
								{/if}
							{/each}
						</div>
					{/each}
				</div>
				<span class="streak mono">{r.habit.streakText}</span>
				<span class="rate mono">{r.rate}</span>
			</div>
		{/each}
	</div>
</div>

<div class="legend">
	<span><span class="cell done" aria-hidden="true"></span>done</span>
	<span><span class="cell missed" aria-hidden="true"></span>missed</span>
	<span><span class="cell skipped" aria-hidden="true"></span>skipped</span>
	<span><span class="cell notdue" aria-hidden="true"></span>not due</span>
	<span><span class="cell open today" aria-hidden="true"></span>today</span>
	<span class="rule">
		A skipped day keeps the streak. A missed day ends it. Press a square to change it.
	</span>
</div>

<style>
	.scroll {
		overflow-x: auto;
	}
	.grid {
		min-width: 720px;
	}
	.line {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 46px;
		padding: 4px 14px;
		border-top: 1px solid var(--line-3);
	}
	.line.head {
		align-items: flex-end;
		min-height: 0;
		padding: 10px 14px 8px;
		border-top: 0;
		font-size: 11px;
		color: var(--muted);
	}
	.line.selected {
		background: var(--tasks-wash);
	}
	.name {
		flex: 0 0 180px;
		min-width: 0;
		color: var(--ink);
		text-decoration: none;
	}
	.head .name {
		color: inherit;
	}
	.title {
		display: block;
		font-weight: 500;
	}
	.selected .title {
		font-weight: 600;
	}
	.plan {
		display: block;
		font-size: 11px;
		color: var(--muted);
	}
	.weeks {
		flex: 1;
		min-width: 0;
		display: flex;
		gap: 12px;
	}
	.week-head {
		flex: 1;
		min-width: 0;
	}
	.week-head .current {
		color: var(--ink);
		font-weight: 500;
	}
	.cells {
		flex: 1;
		min-width: 0;
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 3px;
	}
	.letters {
		margin-top: 4px;
		text-align: center;
	}
	.letters .today {
		color: var(--ink);
		font-weight: 600;
	}
	.streak {
		flex: 0 0 64px;
		text-align: right;
		font-size: 12px;
		color: var(--tasks-dark);
	}
	.rate {
		flex: 0 0 44px;
		text-align: right;
		font-size: 12px;
		color: var(--muted);
	}
	.head .streak,
	.head .rate {
		font-size: 11px;
		color: inherit;
	}

	.cell {
		aspect-ratio: 1 / 1;
		padding: 0;
		border: 1px solid var(--line-3);
		border-radius: 4px;
		background: transparent;
	}
	.cell.done {
		border: 0;
		background: var(--tasks);
	}
	.cell.missed {
		border: 1.5px solid var(--hollow);
		background: var(--panel);
	}
	.cell.skipped {
		border: 0;
		background: var(--tasks-soft);
	}
	.cell.notdue {
		border: 0;
		background: var(--neutral-tint);
	}
	.cell.open {
		background: var(--panel);
	}
	.cell.today {
		border: 2px solid var(--ink);
	}

	.legend {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 18px;
		padding: 12px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
		font-size: 13px;
	}
	.legend > span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.legend .cell {
		width: 14px;
	}
	.legend .rule {
		margin-left: auto;
	}
</style>
