<script lang="ts">
	// The habit tracker: one row for each habit, one square for each day, five weeks.
	// A square on a due day is a button: it steps through done, skipped and not done.
	import { actions } from '#lib/actions.js';
	import { shareDone, windowStates, type HabitView } from '#lib/data/habit-view.js';
	import type { DayState } from '#lib/data/habits.js';
	import { addDays, monthShort, shortDay, type Day } from '#lib/utils/dates.js';
	import DayGrid from './DayGrid.svelte';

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

	const WEEKS = 5;
	const WORDS: Record<DayState, string> = {
		done: 'done',
		missed: 'missed',
		skipped: 'skipped',
		open: 'not done yet',
		notdue: 'not due',
		later: 'later'
	};

	const rows = $derived(
		habits.map((h) => {
			const states = windowStates(h, from, addDays(from, WEEKS * 7 - 1));
			return {
				id: h.id,
				title: h.title,
				plan: h.plan,
				streakText: h.streakText,
				states,
				rate: shareDone(states.map((s) => s.state))
			};
		})
	);
	type Row = (typeof rows)[number];

	function step(habitId: string, day: Day, state: DayState) {
		const next = state === 'done' ? 'skipped' : state === 'skipped' ? 'open' : 'done';
		void actions.setHabitDay(habitId, day, next);
	}
</script>

<DayGrid what="HABIT" {rows} {from} weeks={WEEKS} {today} {selectedId} {hrefFor}>
	{#snippet head()}
		<span class="streak head">STREAK</span>
		<span class="rate head">DONE</span>
	{/snippet}
	{#snippet squares(r: Row, week: number)}
		{#each r.states.slice(week * 7, week * 7 + 7) as c (c.day)}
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
					aria-label="{r.title}, {shortDay(c.day)} {monthShort(c.day)}: {WORDS[
						c.state
					]}. Press to change."
					onclick={() => step(r.id, c.day, c.state)}
				></button>
			{/if}
		{/each}
	{/snippet}
	{#snippet after(r: Row)}
		<span class="streak mono">{r.streakText}</span>
		<span class="rate mono">{r.rate}</span>
	{/snippet}
	{#snippet legend()}
		<span><span class="cell done" aria-hidden="true"></span>done</span>
		<span><span class="cell missed" aria-hidden="true"></span>missed</span>
		<span><span class="cell skipped" aria-hidden="true"></span>skipped</span>
		<span><span class="cell notdue" aria-hidden="true"></span>not due</span>
		<span><span class="cell open today" aria-hidden="true"></span>today</span>
		<span class="rule">
			A skipped day keeps the streak. A missed day ends it. Press a square to change it.
		</span>
	{/snippet}
</DayGrid>

<style>
	.streak {
		flex: 0 0 64px;
		text-align: right;
		font-size: 12px;
		color: var(--a-dark);
	}
	.rate {
		flex: 0 0 44px;
		text-align: right;
		font-size: 12px;
		color: var(--muted);
	}
	.streak.head,
	.rate.head {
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
		background: var(--a);
	}
	.cell.missed {
		border: 1.5px solid var(--hollow);
		background: var(--panel);
	}
	.cell.skipped {
		border: 0;
		background: var(--a-soft);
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
</style>
