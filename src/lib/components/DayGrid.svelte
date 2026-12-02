<script lang="ts" module>
	/** What the grid itself shows of a row. The screen draws the squares and the last columns. */
	export interface GridRow {
		id: string;
		title: string;
		/** The short line under the name. */
		plan: string;
		/** A row that is set aside, such as a tracker that is stopped: its name is grey. */
		muted?: boolean;
		/** What the squares of the row say, as words, when they are a picture and not buttons. */
		daysLabel?: string;
	}
</script>

<script lang="ts" generics="Row extends GridRow">
	// A grid of day squares: one row for each thing, one square for each day, week by week.
	// The habit grid and the tracker grid both fill it. Each draws its own squares, its own
	// columns after the weeks and its own legend, and gives those their colours and widths.
	import type { Snippet } from 'svelte';
	import { addDays, dayOfMonth, monthShort, weekNumber, type Day } from '#lib/utils/dates.js';

	let {
		what,
		rows,
		from,
		weeks,
		today,
		selectedId,
		hrefFor,
		roomy = false,
		head,
		squares,
		after,
		legend
	}: {
		/** The word above the names, such as "HABIT". */
		what: string;
		rows: Row[];
		/** The Monday of the first week shown. */
		from: Day;
		/** How many weeks are shown. */
		weeks: number;
		today: Day;
		selectedId: string | null;
		hrefFor: (id: string) => string;
		/** Taller rows and a wider name, for rows that hold a button. */
		roomy?: boolean;
		/** The heads of the columns after the weeks. */
		head: Snippet;
		/** The seven squares of one week of a row. The number is the week, from 0. */
		squares: Snippet<[Row, number]>;
		/** The columns of a row after the weeks. */
		after: Snippet<[Row]>;
		legend: Snippet;
	} = $props();

	const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];

	const heads = $derived(
		Array.from({ length: weeks }, (_, w) => {
			const start = addDays(from, w * 7);
			const days = Array.from({ length: 7 }, (_, i) => addDays(start, i));
			return {
				start,
				days,
				label: `W${weekNumber(start)} · ${dayOfMonth(start)} ${monthShort(start)}`,
				current: days.includes(today)
			};
		})
	);
</script>

<div class="scroll-x">
	<div class="grid" class:roomy>
		<div class="line head mono" aria-hidden="true">
			<span class="name">{what}</span>
			<div class="weeks">
				{#each heads as w (w.start)}
					<div class="week-head">
						<div class:current={w.current}>{w.label}</div>
						<div class="cells letters">
							{#each w.days as d, i (d)}<span class:today={d === today}>{LETTERS[i]}</span>{/each}
						</div>
					</div>
				{/each}
			</div>
			{@render head()}
		</div>
		{#each rows as r (r.id)}
			<div class="line" class:selected={r.id === selectedId} class:muted={r.muted}>
				<a
					class="name"
					href={hrefFor(r.id)}
					aria-current={r.id === selectedId ? 'true' : undefined}
				>
					<span class="title">{r.title}</span>
					<span class="plan mono">{r.plan}</span>
				</a>
				<div class="weeks" role={r.daysLabel ? 'img' : undefined} aria-label={r.daysLabel}>
					{#each heads as w, i (w.start)}
						<div class="cells">{@render squares(r, i)}</div>
					{/each}
				</div>
				{@render after(r)}
			</div>
		{/each}
	</div>
</div>
<div class="legend">{@render legend()}</div>

<style>
	.grid {
		--row-min: 46px;
		--row-pad: 4px;
		--name-width: 180px;
		min-width: 720px;
	}
	.grid.roomy {
		--row-min: 56px;
		--row-pad: 6px;
		--name-width: 190px;
		/* Fits beside the sidebar on a 1280px screen without scrolling sideways. */
		min-width: 960px;
	}
	.line {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: var(--row-min);
		padding: var(--row-pad) 14px;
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
		background: var(--a-wash);
	}
	.name {
		flex: 0 0 var(--name-width);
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
	.muted .title {
		color: var(--muted);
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
	/* The legend is written by the screen that fills the grid. */
	.legend > :global(span) {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.legend :global(.cell) {
		width: 14px;
	}
	.legend :global(.rule) {
		margin-left: auto;
	}
</style>
