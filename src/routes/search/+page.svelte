<script lang="ts">
	// Search: everything that matches the words, in every area. The bar shows the first four
	// as you type; this screen shows them all.
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Bar from '#lib/bar/Bar.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import { BUY_FIND_SQL } from '#lib/data/buy.js';
	import {
		SEARCH_SQL,
		TAGS_FIND_SQL,
		ftsQuery,
		likeContains,
		type Hit,
		type TagHit
	} from '#lib/data/search.js';
	import { db } from '#lib/db/index.js';
	import { areaById, kindOf, type ItemKind } from '#lib/design/kinds.js';
	import { itemHref } from '#lib/design/links.js';
	import { shortDay } from '#lib/utils/dates.js';

	const MOST = 200;
	const q = $derived((page.url.searchParams.get('q') ?? '').trim());

	let hits = $state.raw<Hit[]>([]);
	let tags = $state.raw<TagHit[]>([]);
	let ready = $state(false);

	// The search runs when the words change, and again when anything is written:
	// a hit that was deleted from another screen does not stay here.
	async function run(words: string) {
		const fts = ftsQuery(words);
		const like = likeContains(words.toLowerCase());
		const found = fts ? await db().query<Hit>(SEARCH_SQL, [fts, MOST]) : [];
		// Clips are also found by their shop and their link.
		const clips =
			words.length >= 3
				? (await db().query<Hit>(BUY_FIND_SQL, [like, like])).filter(
						(c) => !found.some((f) => f.id === c.id)
					)
				: [];
		const tagHits = words ? await db().query<TagHit>(TAGS_FIND_SQL, [like, 8]) : [];
		if (words !== q) return;
		hits = [...found, ...clips];
		tags = tagHits;
		ready = true;
	}
	$effect(() => {
		const words = q;
		ready = false;
		void run(words);
		return db().subscribe(['items', 'item_tags', 'tags', 'buys'], () => void run(words));
	});

	const ORDER: ItemKind[] = [
		'todo',
		'project',
		'checklist',
		'grocery',
		'buy',
		'event',
		'note',
		'journal',
		'saved',
		'capture'
	];
	const groups = $derived(
		ORDER.map((kind) => ({
			kind,
			area: areaById(kindOf(kind).area),
			items: hits.filter((h) => h.kind === kind)
		})).filter((g) => g.items.length > 0)
	);
	const NAMES: Partial<Record<ItemKind, string>> = {
		todo: 'to-dos',
		project: 'projects',
		checklist: 'checklists',
		grocery: 'grocery',
		buy: 'to buy',
		event: 'events',
		note: 'notes',
		journal: 'journal',
		saved: 'saved',
		capture: 'inbox'
	};
	const label = (h: Hit) => h.title || h.body.split('\n')[0] || 'no text';
	const under = (h: Hit) => (h.title && h.body ? h.body.split('\n')[0] : '');
</script>

<svelte:head><title>Search · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={!q
		? 'type in the bar to search'
		: ready
			? `${hits.length}${hits.length === MOST ? ' or more' : ''} found for "${q}"`
			: 'searching'}
	title="Search"
/>

<Bar />

<div class="results">
	{#if tags.length}
		<div class="tags">
			<span class="k mono">TAGS</span>
			{#each tags as t (t.name)}
				<a class="chip mono" href={resolve('/tags/[name]', { name: t.name })}>#{t.name} {t.n}</a>
			{/each}
		</div>
	{/if}
	{#each groups as g (g.kind)}
		<Panel area={g.area.id} title={`search / ${NAMES[g.kind] ?? g.kind}`}>
			{#snippet meta()}<span>{g.items.length}</span>{/snippet}
			{#each g.items as h (h.id)}
				<a class="hit" href={itemHref(h)}>
					<span class="title" class:serif={h.kind === 'journal'}>
						{h.kind === 'journal' && h.day ? `${shortDay(h.day)}: ` : ''}{label(h)}
					</span>
					{#if under(h)}<span class="under">{under(h)}</span>{/if}
					{#if h.kind === 'event' && h.day}<span class="when mono">{shortDay(h.day)}</span>{/if}
				</a>
			{/each}
		</Panel>
	{:else}
		{#if q && ready}
			<p class="empty">
				Nothing has the words "{q}". Every word must be in the item. The last word may be the start
				of a word.
			</p>
		{:else if !q}
			<p class="empty">
				Type a few words in the bar above. Enter opens this screen with everything that matches.
			</p>
		{/if}
	{/each}
</div>

<style>
	.results {
		display: flex;
		flex-direction: column;
		gap: var(--gap);
		max-width: 860px;
		margin-top: var(--gap);
	}
	.tags {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
	}
	.k {
		margin-right: 6px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.chip {
		padding: 3px 9px;
		border-radius: var(--radius-xs);
		background: var(--tags-tint);
		color: var(--tags-dark);
		font-size: 12px;
		text-decoration: none;
	}
	.hit {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 2px 12px;
		min-height: 44px;
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
		color: var(--ink);
		text-decoration: none;
	}
	.hit:first-of-type {
		border-top: 0;
	}
	.hit:hover {
		background: var(--ground);
	}
	.title {
		font-weight: 500;
	}
	.title.serif {
		font-style: italic;
		font-weight: 400;
	}
	.under {
		flex: 1 1 240px;
		min-width: 0;
		color: var(--ink-2);
		font-size: 13px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.when {
		margin-left: auto;
		font-size: 12px;
		color: var(--muted);
	}
	.empty {
		padding: 14px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}
</style>
