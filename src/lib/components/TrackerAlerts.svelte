<script lang="ts">
	// The alerts of the custom trackers, at the top of Today: the ones that ask for attention
	// now, and the ones that come later today. It shows nothing when there are none.
	import { actions } from '#lib/actions.js';
	import { laterTime, logVerb, planText, type TrackerView } from '#lib/data/trackers.js';
	import { trackerHref } from '#lib/design/links.js';
	import { liveTrackers } from '#lib/trackers/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { toDay } from '#lib/utils/dates.js';
	import Panel from './Panel.svelte';
	import WaitBar from './WaitBar.svelte';

	const live = liveTrackers();
	const shown = $derived(live.views.filter((v) => v.row.show_today === 1 && !v.row.stopped_at));
	const due = $derived(shown.filter((v) => v.status.due));
	const next = $derived(
		shown
			.filter(
				(v) => !v.status.due && v.status.next && toDay(new Date(v.status.next.at)) === clock.today
			)
			.slice(0, 3)
	);
	const hrefFor = (v: TrackerView) => trackerHref(v.row.id);
	/** "1 day late · every 3 days" */
	const line = (v: TrackerView) =>
		`${v.status.nextText === 'today' ? 'due today' : v.status.nextText} · ${planText(v.row.log_kind, v.alerts)}`;
</script>

{#snippet logButton(v: TrackerView, solid: boolean)}
	{#if v.row.log_kind === 'amount'}
		<a class="btn" class:solid href={hrefFor(v)}>{logVerb(v)}</a>
	{:else}
		<button
			type="button"
			class="btn"
			class:solid
			aria-label="{logVerb(v)}: {v.row.title}"
			onclick={() => actions.logNow(v.row.id)}
		>
			{logVerb(v)}
		</button>
	{/if}
{/snippet}

{#if due.length || next.length}
	<div class="alerts" id="alerts">
		{#if due.length}
			<Panel area="trackers" title="alerts / now">
				{#snippet meta()}<span>{due.length}</span>{/snippet}
				{#each due as v (v.row.id)}
					<div class="row">
						<div class="what">
							<a class="title" href={hrefFor(v)}>{v.row.title}</a>
							<div class="mono line" class:late={v.status.late}>{line(v)}</div>
						</div>
						{@render logButton(v, true)}
						<button
							type="button"
							class="btn quiet"
							aria-label="Later: {v.row.title}"
							onclick={() =>
								actions.updateTracker(v.row.id, {
									snoozedUntil: laterTime(v.status.next!, Date.now())
								})}
						>
							Later
						</button>
					</div>
				{/each}
			</Panel>
		{/if}
		{#if next.length}
			<Panel area="trackers" title="alerts / next">
				{#snippet meta()}<span>from {next[0].status.nextText}</span>{/snippet}
				{#each next as v (v.row.id)}
					<div class="row">
						<div class="what">
							<a class="title" href={hrefFor(v)}>{v.row.title}</a>
							<div class="bar"><WaitBar status={v.status} /></div>
						</div>
						<span class="chip mono">{v.status.nextText}</span>
						{@render logButton(v, false)}
					</div>
				{/each}
			</Panel>
		{/if}
	</div>
{/if}

<style>
	.alerts {
		display: flex;
		flex-wrap: wrap;
		gap: var(--gap);
		margin-top: var(--gap);
	}
	.alerts > :global(*) {
		flex: 1 1 360px;
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		min-height: 56px;
		padding: 8px 14px;
		border-top: 1px solid var(--line-3);
	}
	.row:first-of-type {
		border-top: 0;
	}
	.what {
		flex: 1 1 180px;
		min-width: 0;
	}
	.title {
		color: var(--ink);
		font-weight: 600;
		text-decoration: none;
	}
	.title:hover {
		text-decoration: underline;
	}
	.line {
		font-size: 12px;
		color: var(--muted);
	}
	.line.late {
		color: var(--journal-dark);
	}
	.bar {
		margin-top: 2px;
	}
	.chip {
		padding: 3px 10px;
		border-radius: var(--radius-xs);
		background: var(--calendar-tint);
		color: var(--calendar-dark);
		font-size: 12px;
	}
	.btn {
		min-height: 44px;
		justify-content: center;
	}
	.btn.solid {
		min-width: 96px;
	}
</style>
