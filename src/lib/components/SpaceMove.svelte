<script lang="ts">
	// Moves one item into another space. It sits beside the label that says who can see the item,
	// and it is there only when there is another space to move to.
	// A journal entry has no such control: it is the entry of its day in its space.
	import { bar } from '#lib/bar/state.svelte.js';
	import { moveToSpace } from '#lib/data/spaces.js';
	import { db, device } from '#lib/db/index.js';
	import { liveSpaces } from '#lib/spaces/live.svelte.js';

	let { itemId, title = '' }: { itemId: string; title?: string } = $props();

	const spaces = liveSpaces();

	async function move(e: Event) {
		const select = e.currentTarget as HTMLSelectElement;
		const to = spaces.others.find((s) => s.id === select.value);
		select.value = '';
		if (!to) return;
		const result = await moveToSpace(db(), device(), itemId, to.id);
		if (result === 'ok') {
			bar.note = {
				text: `moved to the space ${to.name}${title ? `: ${title}` : ''}`,
				area: 'today'
			};
		}
	}
</script>

{#if spaces.others.length}
	<select class="move" aria-label="Move to another space" onchange={move}>
		<option value="">Move to…</option>
		{#each spaces.others as s (s.id)}
			<option value={s.id}>{s.name}</option>
		{/each}
	</select>
{/if}

<style>
	.move {
		min-height: 30px;
		max-width: 140px;
		padding: 0 6px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: transparent;
		color: var(--ink-2);
		font: inherit;
		cursor: pointer;
	}
	.move:hover {
		border-color: var(--ink-2);
	}
</style>
