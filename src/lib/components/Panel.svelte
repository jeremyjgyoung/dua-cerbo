<script lang="ts">
	// A widget: a bordered panel with a tinted mono header strip such as "tasks / today".
	import type { Snippet } from 'svelte';
	import type { AreaId } from '#lib/design/kinds.js';

	let {
		area,
		title,
		meta,
		children,
		id = undefined
	}: {
		area: AreaId;
		title: string;
		/** Shown at the right of the header strip. */
		meta?: Snippet;
		children: Snippet;
		id?: string;
	} = $props();

	const headingId = $props.id();
</script>

<section class="panel" data-area={area} aria-labelledby={headingId} {id}>
	<header>
		<span class="square" aria-hidden="true"></span>
		<h2 id={headingId}>{title}</h2>
		{#if meta}<span class="meta">{@render meta()}</span>{/if}
	</header>
	{@render children()}
</section>

<style>
	.panel {
		min-width: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--panel);
		overflow: hidden;
	}
	header {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
		padding: 9px 14px;
		background: var(--a-tint);
		color: var(--a-dark);
		font-family: var(--mono);
		font-size: 12px;
	}
	.square {
		width: 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--a);
	}
	h2 {
		font: inherit;
		font-weight: 500;
	}
	.meta {
		margin-left: auto;
		display: inline-flex;
		align-items: center;
		gap: 10px;
	}
	.meta :global(a) {
		color: inherit;
		font-weight: 500;
	}
</style>
