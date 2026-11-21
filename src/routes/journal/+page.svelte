<script lang="ts">
	// Journal: a month of days, the newest entries, and the entry for the selected day.
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Bar from '#lib/bar/Bar.svelte';
	import EntryEditor from '#lib/components/EntryEditor.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import {
		ENTRIES_SQL,
		ENTRY_DAYS_SQL,
		ENTRY_SQL,
		JOURNAL_TABLES,
		yearBefore,
		type EntryRow
	} from '#lib/data/journal.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import {
		addDays,
		dayOfMonth,
		fromDay,
		mondayOf,
		monthName,
		shortDay,
		toDay,
		type Day
	} from '#lib/utils/dates.js';

	const today = $derived(clock.today);
	const picked = $derived(page.url.searchParams.get('day'));
	const selected = $derived<Day>(picked && /^\d{4}-\d{2}-\d{2}$/.test(picked) ? picked : today);

	// The month on show follows the selected day, until the arrows move it.
	let shift = $state(0);
	const monthStart = $derived.by(() => {
		const d = fromDay(selected);
		return toDay(new Date(d.getFullYear(), d.getMonth() + shift, 1, 12));
	});
	const monthEnd = $derived.by(() => {
		const d = fromDay(monthStart);
		return toDay(new Date(d.getFullYear(), d.getMonth() + 1, 0, 12));
	});
	const weeks = $derived.by(() => {
		const out: Day[][] = [];
		for (let start = mondayOf(monthStart); start <= monthEnd; start = addDays(start, 7)) {
			out.push([0, 1, 2, 3, 4, 5, 6].map((i) => addDays(start, i)));
		}
		return out;
	});

	const written = liveQuery<{ day: Day }>(
		ENTRY_DAYS_SQL,
		() => [addDays(monthStart, -7), addDays(monthEnd, 7)],
		JOURNAL_TABLES
	);
	const writtenSet = $derived(new Set(written.rows.map((r) => r.day)));
	const lastWeek = liveQuery<{ day: Day }>(
		ENTRY_DAYS_SQL,
		() => [addDays(today, -6), today],
		JOURNAL_TABLES
	);
	const entries = liveQuery<EntryRow>(ENTRIES_SQL, () => [8], JOURNAL_TABLES);
	const before = liveQuery<EntryRow>(ENTRY_SQL, () => [yearBefore(selected)], JOURNAL_TABLES);

	const dayHref = (day: Day) => resolve('/journal') + (day === today ? '' : `?day=${day}`);
	const inMonth = (day: Day) => day >= monthStart && day <= monthEnd;
	const firstLine = (body: string) => {
		const line = body.split('\n')[0];
		return line.length > 90 ? line.slice(0, 87) + '…' : line;
	};
</script>

<svelte:head><title>Journal · Dua Cerbo</title></svelte:head>

<PageHeader kicker={`${lastWeek.rows.length} of the last 7 days have an entry`} title="Journal">
	<a class="btn" data-area="journal" href={resolve('/journal/new')}>
		<svg
			aria-hidden="true"
			width="12"
			height="12"
			viewBox="0 0 12 12"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
		>
			<path d="M6 1v10M1 6h10" />
		</svg>
		Write today
	</a>
</PageHeader>

<Bar home="journal" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col side">
		<Panel
			area="journal"
			title={`journal / ${monthName(monthStart).toLowerCase()} ${monthStart.slice(0, 4)}`}
		>
			{#snippet meta()}
				<button type="button" class="arrow" aria-label="Month before" onclick={() => (shift -= 1)}>
					←
				</button>
				<button type="button" class="arrow" aria-label="Month after" onclick={() => (shift += 1)}>
					→
				</button>
			{/snippet}
			<div class="month">
				<div class="letters mono" aria-hidden="true">
					{#each ['M', 'T', 'W', 'T', 'F', 'S', 'S'] as l, i (i)}<span>{l}</span>{/each}
				</div>
				{#each weeks as week (week[0])}
					<div class="week">
						{#each week as d (d)}
							{#if d > today}
								<span class="day later" class:out={!inMonth(d)}>{dayOfMonth(d)}</span>
							{:else}
								<a
									class="day"
									class:has={writtenSet.has(d)}
									class:out={!inMonth(d)}
									class:today={d === today}
									href={dayHref(d)}
									aria-current={d === selected ? 'date' : undefined}
									aria-label={`${shortDay(d)} ${monthName(d)}${writtenSet.has(d) ? ', has an entry' : ', no entry'}`}
								>
									{dayOfMonth(d)}
								</a>
							{/if}
						{/each}
					</div>
				{/each}
				<div class="legend">
					<span><span class="day has sample" aria-hidden="true"></span>has an entry</span>
					<span><span class="day today sample" aria-hidden="true"></span>today</span>
				</div>
			</div>
		</Panel>

		<Panel area="journal" title="journal / newest">
			{#snippet meta()}<span>{entries.rows.length}</span>{/snippet}
			<div class="list">
				{#each entries.rows as e (e.id)}
					<a href={dayHref(e.day)} aria-current={e.day === selected ? 'true' : undefined}>
						<span class="when mono">{e.day === today ? 'Today' : shortDay(e.day)}</span>
						<span class="serif line">{firstLine(e.body)}</span>
					</a>
				{:else}
					{#if entries.ready}<p class="empty">
							No entries yet. Write the first one on the right.
						</p>{/if}
				{/each}
			</div>
		</Panel>
	</div>

	<div class="col main">
		<Panel
			area="journal"
			title={selected === today
				? 'journal / today'
				: `journal / ${shortDay(selected).toLowerCase()}`}
		>
			{#key selected}
				<EntryEditor day={selected} />
			{/key}
		</Panel>

		{#if before.rows[0]?.body}
			<Panel area="journal" title="journal / a year ago">
				<p class="serif ago">{before.rows[0].body}</p>
			</Panel>
		{/if}
	</div>
</div>

<style>
	.cols {
		display: flex;
		flex-wrap: wrap;
		gap: var(--gap);
		margin-top: var(--gap);
	}
	.col {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: var(--gap);
	}
	.side {
		flex: 1 1 320px;
	}
	.main {
		flex: 1.6 1 480px;
	}
	.arrow {
		min-width: 30px;
		min-height: 26px;
		border: 0;
		border-radius: var(--radius-xs);
		background: var(--panel);
		color: var(--journal-dark);
	}
	.month {
		padding: 12px 14px 14px;
	}
	.letters,
	.week {
		display: grid;
		grid-template-columns: repeat(7, minmax(0, 1fr));
		gap: 4px;
	}
	.letters {
		margin-bottom: 6px;
		font-size: 11px;
		color: var(--muted);
		text-align: center;
	}
	.week + .week {
		margin-top: 4px;
	}
	.day {
		display: flex;
		align-items: center;
		justify-content: center;
		min-height: 36px;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: var(--neutral-tint);
		color: var(--ink);
		font-family: var(--mono);
		font-size: 12px;
		text-decoration: none;
	}
	.day.has {
		background: var(--journal);
		color: #fff;
	}
	.day.out {
		opacity: 0.45;
	}
	.day.later {
		background: none;
		color: var(--muted);
	}
	.day.today {
		border: 2px solid var(--ink);
	}
	.day[aria-current='date'] {
		outline: 2px solid var(--journal-dark);
		outline-offset: 2px;
	}
	.legend {
		display: flex;
		gap: 16px;
		margin-top: 12px;
		font-size: 13px;
		color: var(--ink-2);
	}
	.legend > span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.sample {
		width: 14px;
		min-height: 14px;
		border-radius: 4px;
	}
	.list a {
		display: flex;
		gap: 12px;
		padding: 11px 14px;
		border-top: 1px solid var(--line-3);
		color: var(--ink);
		text-decoration: none;
	}
	.list a:first-child {
		border-top: 0;
	}
	.list a[aria-current='true'] {
		background: var(--journal-wash);
		box-shadow: inset 3px 0 0 var(--journal);
	}
	.when {
		flex: 0 0 52px;
		padding-top: 3px;
		font-size: 12px;
		color: var(--muted);
	}
	.line {
		flex: 1;
		min-width: 0;
		font-size: 15px;
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
	.ago {
		padding: 14px 16px 16px;
		font-style: italic;
		font-size: 16px;
		line-height: 1.5;
		white-space: pre-wrap;
	}
</style>
