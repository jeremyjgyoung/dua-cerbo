<script lang="ts">
	// The list of custom trackers: three weeks of day squares, how long since the last time,
	// when the next alert comes, and one button that logs it.
	import {
		dayCells,
		logVerb,
		planText,
		waitAlert,
		type CellState,
		type TrackerView
	} from '#lib/data/trackers.js';
	import { addDays, shortDay, type Day } from '#lib/utils/dates.js';
	import DayGrid from './DayGrid.svelte';
	import WaitBar from './WaitBar.svelte';

	let {
		views,
		from,
		today,
		now,
		selectedId,
		hrefFor,
		onlog
	}: {
		views: TrackerView[];
		/** The Monday of the first week shown. Three weeks follow. */
		from: Day;
		today: Day;
		now: number;
		selectedId: string | null;
		hrefFor: (id: string) => string;
		onlog: (v: TrackerView) => void;
	} = $props();

	const WORDS: Record<CellState, string> = {
		logged: 'logged',
		late: 'late, nothing logged',
		none: 'nothing logged',
		later: 'not yet'
	};
	const WEEKS = 3;

	const rows = $derived(
		views.map((v) => {
			const cells = dayCells(v.logs, waitAlert(v.alerts), from, addDays(from, WEEKS * 7 - 1), now);
			const logged = cells.filter((c) => c.state === 'logged').length;
			const late = cells.filter((c) => c.state === 'late').length;
			const stopped = !!v.row.stopped_at;
			return {
				id: v.row.id,
				title: v.row.title,
				plan: stopped ? 'stopped' : planText(v.row.log_kind, v.alerts),
				muted: stopped,
				daysLabel: `Logged on ${logged} of the last ${WEEKS * 7} days, late on ${late}`,
				v,
				stopped,
				cells
			};
		})
	);
	type Row = (typeof rows)[number];
</script>

<DayGrid what="TRACKER" {rows} {from} weeks={WEEKS} {today} {selectedId} {hrefFor} roomy>
	{#snippet head()}
		<span class="since">SINCE THE LAST TIME</span>
		<span class="next">NEXT</span>
		<span class="do"></span>
	{/snippet}
	{#snippet squares(r: Row, week: number)}
		{#each r.cells.slice(week * 7, week * 7 + 7) as c (c.day)}
			<span
				class="cell {c.state}"
				class:today={c.day === today}
				title="{shortDay(c.day)}: {WORDS[c.state]}"
			></span>
		{/each}
	{/snippet}
	{#snippet after(r: Row)}
		{@const s = r.v.status}
		<div class="since"><WaitBar status={s} /></div>
		<span class="next">
			{#if s.nextText}
				<span class="chip mono" class:late={s.late}>{s.nextText}</span>
			{:else}
				<span class="chip mono none">{r.stopped ? 'stopped' : 'no alert'}</span>
			{/if}
		</span>
		<span class="do">
			{#if !r.stopped}
				<button
					type="button"
					class="btn"
					class:solid={s.due}
					aria-label="{logVerb(r.v)}: {r.title}"
					onclick={() => onlog(r.v)}
				>
					{logVerb(r.v)}
				</button>
			{/if}
		</span>
	{/snippet}
	{#snippet legend()}
		<span><span class="cell logged" aria-hidden="true"></span>logged</span>
		<span><span class="cell late" aria-hidden="true"></span>late</span>
		<span><span class="cell none" aria-hidden="true"></span>nothing</span>
		<span><span class="cell none today" aria-hidden="true"></span>today</span>
		<span class="rule">
			A tracker counts from the last time, not from the calendar. The bar is full when the alert
			comes.
		</span>
	{/snippet}
</DayGrid>

<style>
	.cell {
		aspect-ratio: 1 / 1;
		max-height: 22px;
		border: 1px solid var(--line-3);
		border-radius: 4px;
		background: transparent;
	}
	.cell.logged {
		border: 0;
		background: var(--a);
	}
	.cell.late {
		border: 0;
		background: var(--journal);
	}
	.cell.none {
		border: 0;
		background: var(--neutral-tint);
	}
	.cell.today {
		border: 2px solid var(--ink);
	}
	.since {
		flex: 0 0 190px;
		min-width: 0;
	}
	.next {
		flex: 0 0 96px;
		text-align: center;
	}
	.chip {
		display: inline-block;
		padding: 3px 10px;
		border-radius: var(--radius-xs);
		background: var(--calendar-tint);
		color: var(--calendar-dark);
		font-size: 12px;
		white-space: nowrap;
	}
	.chip.late {
		background: var(--journal-tint);
		color: var(--journal-dark);
	}
	.chip.none {
		padding: 2px 9px;
		border: 1px dashed var(--dash);
		background: none;
		color: var(--muted);
	}
	.do {
		flex: 0 0 116px;
		display: flex;
		justify-content: flex-end;
	}
	.do .btn {
		justify-content: center;
		min-width: 104px;
	}
</style>
