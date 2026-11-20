<script lang="ts">
	// The screen for an area that has no screen of its own yet.
	import Bar from '#lib/bar/Bar.svelte';
	import type { AreaId, ItemKind } from '#lib/design/kinds.js';
	import PageHeader from './PageHeader.svelte';

	let {
		area,
		title,
		home = 'search',
		note
	}: {
		area: AreaId;
		title: string;
		home?: ItemKind | 'search';
		/** What you can already do for this area. */
		note: string;
	} = $props();
</script>

<PageHeader kicker="Not built yet" {title} />
<Bar {home} />
<div class="box" data-area={area}>
	<span class="square" aria-hidden="true"></span>
	<p>This screen is not built yet. {note}</p>
</div>

<style>
	.box {
		display: flex;
		align-items: baseline;
		gap: 10px;
		margin-top: 16px;
		padding: 16px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}
	.square {
		flex: 0 0 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--a);
	}
</style>
