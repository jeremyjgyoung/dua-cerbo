<script lang="ts">
	// Small bars: how many to-dos were done on each of the last days. Today is the dark bar.
	let {
		counts,
		labels,
		height = 30,
		wide = false
	}: {
		counts: number[];
		/** One letter for each bar, for example W T F S S M T. */
		labels?: string[];
		height?: number;
		wide?: boolean;
	} = $props();

	const max = $derived(Math.max(1, ...counts));
	const summary = $derived(
		`To-dos done on each of the last ${counts.length} days: ${counts.join(', ')}. The last number is today.`
	);
</script>

<div class="chart" class:wide>
	<div class="bars" role="img" aria-label={summary} style:height="{height}px">
		{#each counts as n, i (i)}
			<span
				class:today={i === counts.length - 1}
				style:height="{Math.max(2, Math.round((n / max) * height))}px"
			></span>
		{/each}
	</div>
	{#if labels}
		<div class="labels mono" aria-hidden="true">
			{#each labels as l, i (i)}<span class:today={i === labels.length - 1}>{l}</span>{/each}
		</div>
	{/if}
</div>

<style>
	.bars {
		display: flex;
		align-items: flex-end;
		gap: 4px;
	}
	.bars span {
		width: 10px;
		border-radius: 2px;
		background: var(--tasks-soft);
	}
	.bars span.today {
		background: var(--tasks);
	}
	.wide .bars {
		gap: 6px;
	}
	.wide .bars span {
		flex: 1;
		width: auto;
		border-radius: 3px;
	}
	.labels {
		display: flex;
		gap: 6px;
		margin-top: 6px;
		font-size: 11px;
		color: var(--muted);
		text-align: center;
	}
	.labels span {
		flex: 1;
	}
	.labels .today {
		color: var(--ink);
	}
</style>
