<script lang="ts">
	// The links of one item: what it links to, what links to it, and a field to add a link.
	// A link can go to any kind of item.
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import {
		LINKS_FROM_SQL,
		LINKS_TO_SQL,
		LINK_TABLES,
		itemLabel,
		type LinkedRow
	} from '#lib/data/items.js';
	import { SEARCH_SQL, ftsQuery, type Hit } from '#lib/data/search.js';
	import { db } from '#lib/db/index.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { areaById, kindOf, type ItemKind } from '#lib/design/kinds.js';

	let { itemId }: { itemId: string } = $props();

	const from = liveQuery<LinkedRow>(LINKS_FROM_SQL, () => [itemId], LINK_TABLES);
	const to = liveQuery<LinkedRow>(LINKS_TO_SQL, () => [itemId], LINK_TABLES);

	let text = $state('');
	let hits = $state.raw<Hit[]>([]);

	$effect(() => {
		const q = ftsQuery(text);
		const linked = new Set(from.rows.map((l) => l.id));
		let dead = false;
		if (!q) {
			hits = [];
			return;
		}
		db()
			.query<Hit>(SEARCH_SQL, [q, 8])
			.then((rows) => {
				if (!dead) hits = rows.filter((h) => h.id !== itemId && !linked.has(h.id)).slice(0, 5);
			})
			.catch(() => {});
		return () => {
			dead = true;
		};
	});

	const hrefFor = (kind: ItemKind, id: string) =>
		kind === 'todo'
			? resolve('/tasks') + `?item=${id}`
			: kind === 'note'
				? resolve('/notes') + `?note=${id}`
				: kind === 'saved'
					? resolve('/saved') + `?item=${id}`
					: resolve(areaById(kindOf(kind).area).route as '/');

	async function link(h: Hit) {
		await actions.addLink(itemId, h.id);
		text = '';
	}
</script>

<div class="box">
	{#if from.rows.length}
		<div class="head mono">LINKS TO</div>
		{#each from.rows as l (l.link_id)}
			<div class="row" data-area={kindOf(l.kind).area}>
				<span class="square" aria-hidden="true"></span>
				<a href={hrefFor(l.kind, l.id)}>{itemLabel(l)}</a>
				<button
					type="button"
					class="remove"
					aria-label={`Remove the link to ${itemLabel(l)}`}
					onclick={() => actions.removeLink(l.link_id, itemId)}
				>
					×
				</button>
			</div>
		{/each}
	{/if}

	{#if to.rows.length}
		<div class="head mono">LINKED FROM</div>
		{#each to.rows as l (l.link_id)}
			<div class="row" data-area={kindOf(l.kind).area}>
				<span class="square" aria-hidden="true"></span>
				<a href={hrefFor(l.kind, l.id)}>{itemLabel(l)}</a>
			</div>
		{/each}
	{/if}

	{#if from.ready && to.ready && from.rows.length + to.rows.length === 0}
		<p class="none">No links yet. An item with no link is hard to find later.</p>
	{/if}

	<label class="sr-only" for="link-find">Find an item to link</label>
	<input
		id="link-find"
		type="text"
		placeholder="Find an item to link"
		autocomplete="off"
		bind:value={text}
	/>
	{#each hits as h (h.id)}
		<button type="button" class="hit" data-area={kindOf(h.kind).area} onclick={() => link(h)}>
			<span class="square" aria-hidden="true"></span>
			<span class="label">{itemLabel(h)}</span>
			<span class="mono kind">{kindOf(h.kind).noun}</span>
		</button>
	{:else}
		{#if text.trim() !== ''}<p class="none">Nothing found.</p>{/if}
	{/each}
</div>

<style>
	.box {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 12px 14px 14px;
	}
	.head {
		margin-top: 4px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.row,
	.hit {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
	}
	.square {
		flex: 0 0 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--a);
	}
	.row a {
		flex: 1;
		min-width: 0;
		color: var(--ink);
	}
	.remove {
		min-width: 32px;
		min-height: 32px;
		border: 0;
		border-radius: var(--radius-xs);
		background: none;
		color: var(--muted);
		font-size: 18px;
	}
	.remove:hover {
		background: var(--neutral-tint);
		color: var(--ink);
	}
	.none {
		padding: 4px 0;
		font-size: 13px;
		color: var(--ink-2);
	}
	input {
		min-height: 36px;
		margin-top: 6px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.hit {
		padding: 0 8px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-s);
		background: var(--panel);
		text-align: left;
	}
	.hit .label {
		flex: 1;
		min-width: 0;
	}
	.kind {
		font-size: 11px;
		color: var(--muted);
	}
</style>
