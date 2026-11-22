<script lang="ts">
	// Tags: every tag with a bar split by area, and one tag opened to show its items in each area.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import { itemLabel } from '#lib/data/items.js';
	import { TAG_ITEMS_SQL, type TagItemRow } from '#lib/data/overview.js';
	import { TAGS_ALL_SQL, TAGS_WITH_SQL, TAG_TABLES, type TagRow } from '#lib/data/tags.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { areaById, kindOf, type ItemKind } from '#lib/design/kinds.js';
	import { itemHref } from '#lib/design/links.js';
	import { shortDay } from '#lib/utils/dates.js';
	import PageHeader from './PageHeader.svelte';
	import Panel from './Panel.svelte';

	let { name = null }: { name?: string | null } = $props();

	const tags = liveQuery<TagRow>(TAGS_ALL_SQL, () => [], TAG_TABLES);
	const selectedName = $derived((name ?? tags.rows[0]?.name ?? '').toLowerCase());
	const selected = $derived(tags.rows.find((t) => t.name.toLowerCase() === selectedName) ?? null);
	const items = liveQuery<TagItemRow>(TAG_ITEMS_SQL, () => [selectedName], [
		...TAG_TABLES,
		'journals'
	]);
	const together = liveQuery<{ name: string; n: number }>(
		TAGS_WITH_SQL,
		() => [selectedName],
		TAG_TABLES
	);

	const max = $derived(Math.max(1, ...tags.rows.map((t) => t.total)));
	const used = $derived(tags.rows.filter((t) => t.total > 0).length);

	const PARTS: { key: Exclude<keyof TagRow, 'name' | 'total'>; kind: ItemKind; label: string }[] = [
		{ key: 'todo', kind: 'todo', label: 'tasks' },
		{ key: 'project', kind: 'project', label: 'projects' },
		{ key: 'checklist', kind: 'checklist', label: 'checklists' },
		{ key: 'buy', kind: 'buy', label: 'to buy' },
		{ key: 'event', kind: 'event', label: 'calendar' },
		{ key: 'note', kind: 'note', label: 'notes' },
		{ key: 'journal', kind: 'journal', label: 'journal' },
		{ key: 'saved', kind: 'saved', label: 'saved' }
	];
	const ORDER: ItemKind[] = [
		'project',
		'todo',
		'checklist',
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
			items: items.rows.filter((i) => i.kind === kind)
		})).filter((g) => g.items.length > 0)
	);

	const tagHref = (n: string) => resolve('/tags/[name]', { name: n });
	const split = (t: TagRow) =>
		PARTS.filter((p) => t[p.key] > 0)
			.map((p) => `${t[p.key]} ${p.label}`)
			.join(', ');

	async function remove() {
		if (!selected) return;
		const n = selected.total;
		if (
			!confirm(
				`Delete the tag #${selected.name}? It comes off ${n} ${n === 1 ? 'item' : 'items'}. The items stay.`
			)
		)
			return;
		await actions.deleteTag(selected.name);
		await goto(resolve('/tags'), { reset: false });
	}

	let renaming = $state(false);
	let newName = $state('');
	async function rename(e: SubmitEvent) {
		e.preventDefault();
		if (!selected) return;
		const result = await actions.renameTag(selected.name, newName);
		renaming = false;
		if (result) await goto(tagHref(result), { reset: false });
	}
</script>

<svelte:head><title>Tags · Dua Cerbo</title></svelte:head>

<PageHeader kicker={`${tags.rows.length} tags · ${used} in use`} title="Tags" />

<Bar home="tag" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col main">
		<Panel area="tags" title="tags / all">
			{#snippet meta()}
				<span class="legend">
					{#each PARTS as p (p.key)}
						<span data-area={kindOf(p.kind).area}>
							<span class="square" aria-hidden="true"></span>{p.label}
						</span>
					{/each}
				</span>
			{/snippet}
			{#each tags.rows as t (t.name)}
				<a
					class="tag"
					href={tagHref(t.name)}
					aria-current={t.name === selected?.name ? 'true' : undefined}
				>
					<span class="name mono"><span class="hash">#</span>{t.name}</span>
					<span
						class="bar"
						role="img"
						aria-label={split(t) || 'no items'}
						style:width="{Math.max(2, (t.total / max) * 100)}%"
					>
						{#each PARTS as p (p.key)}
							{#if t[p.key] > 0}<span data-area={kindOf(p.kind).area} style:flex-grow={t[p.key]}
								></span>{/if}
						{/each}
					</span>
					<span class="total mono">{t.total}</span>
				</a>
			{:else}
				{#if tags.ready}<p class="empty">
						No tags yet. Add <span class="mono">#name</span> when you add something.
					</p>{/if}
			{/each}
		</Panel>
	</div>

	{#if selected}
		<div class="col side">
			<Panel area="tags" title={`tag / #${selected.name}`}>
				{#snippet meta()}
					<span>
						{selected.total}
						{selected.total === 1 ? 'item' : 'items'} · {groups.length}
						{groups.length === 1 ? 'area' : 'areas'}
					</span>
				{/snippet}
				<div class="detail">
					<div class="actions" data-area="tags">
						<a class="btn small" href={resolve('/') + `?tag=${encodeURIComponent(selected.name)}`}>
							Show on Today
						</a>
						<button
							type="button"
							class="btn small quiet"
							aria-expanded={renaming}
							onclick={() => {
								renaming = !renaming;
								newName = selected.name;
							}}
						>
							Rename
						</button>
						<button type="button" class="btn small quiet" onclick={remove}>Delete</button>
					</div>
					{#if renaming}
						<form class="rename" onsubmit={rename}>
							<label class="sr-only" for="tag-name">New name for #{selected.name}</label>
							<input
								id="tag-name"
								class="mono"
								type="text"
								autocomplete="off"
								autocapitalize="off"
								bind:value={newName}
							/>
							<button type="submit" class="btn small solid" data-area="tags">Save</button>
							<p>If a tag with the new name exists, the two tags become one.</p>
						</form>
					{/if}

					{#each groups as g (g.kind)}
						<div class="group" data-area={g.area.id}>
							<div class="group-head mono">
								<span class="square" aria-hidden="true"></span>{g.area.label.toUpperCase()} · {g
									.items.length}
							</div>
							{#each g.items as i (i.id)}
								<a class="item" class:serif={g.kind === 'journal'} href={itemHref(i)}>
									{g.kind === 'journal' && i.day ? `${shortDay(i.day)}: ` : ''}{itemLabel(i)}
								</a>
							{/each}
						</div>
					{:else}
						{#if items.ready}<p class="empty">Nothing has this tag now.</p>{/if}
					{/each}

					{#if together.rows.length}
						<div class="with">
							<div class="group-head mono plain">OFTEN USED WITH</div>
							<div class="chips">
								{#each together.rows as w (w.name)}
									<a class="chip mono" href={tagHref(w.name)}>#{w.name} {w.n}</a>
								{/each}
							</div>
						</div>
					{/if}
					<div class="later"><strong>Later:</strong> summarise this tag, or ask it a question.</div>
				</div>
			</Panel>
		</div>
	{/if}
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
	}
	.main {
		flex: 1.5 1 480px;
	}
	.side {
		flex: 1 1 360px;
	}
	.legend {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		color: var(--ink);
	}
	.legend > span {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.square {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--a);
	}
	.tag {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		padding: 0 14px;
		border-top: 1px solid var(--line-3);
		color: var(--ink);
		text-decoration: none;
	}
	.tag:first-of-type {
		border-top: 0;
	}
	.tag[aria-current='true'] {
		background: var(--tags-tint);
	}
	.name {
		flex: 0 0 130px;
		min-width: 0;
		font-size: 13px;
	}
	.tag[aria-current='true'] .name {
		font-weight: 500;
	}
	.hash {
		color: var(--tags);
	}
	.bar {
		display: flex;
		gap: 2px;
		height: 12px;
		min-width: 6px;
		flex: 0 1 auto;
	}
	.tag > .bar {
		max-width: calc(100% - 200px);
	}
	.bar span {
		flex: 0 1 0px;
		min-width: 4px;
		border-radius: 3px;
		background: var(--a);
	}
	.total {
		margin-left: auto;
		font-size: 12px;
		color: var(--muted);
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
	.detail {
		padding: 12px 14px 14px;
	}
	.actions {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.rename {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px;
		margin-top: 10px;
	}
	.rename input {
		flex: 1 1 140px;
		min-width: 0;
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		font-size: 13px;
	}
	.rename p {
		flex: 1 1 100%;
		font-size: 13px;
		color: var(--ink-2);
	}
	.group {
		margin-top: 12px;
		padding-top: 12px;
		border-top: 1px solid var(--line-3);
	}
	.group-head {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--a-dark);
	}
	.group-head.plain {
		color: var(--muted);
	}
	.item {
		display: block;
		padding: 5px 0 0 16px;
		color: var(--ink);
		text-decoration: none;
	}
	.item:hover {
		text-decoration: underline;
	}
	.item.serif {
		font-style: italic;
		font-size: 15px;
	}
	.with {
		margin-top: 12px;
		padding-top: 12px;
		border-top: 1px solid var(--line-3);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 8px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		min-height: 28px;
		padding: 0 10px;
		border-radius: var(--radius-xs);
		background: var(--tags-tint);
		color: var(--tags-dark);
		font-size: 12px;
		text-decoration: none;
	}
	.later {
		margin-top: 12px;
		padding: 10px 12px;
		border: 1px dashed var(--tags-dash);
		border-radius: var(--radius-s);
		color: var(--tags-dark);
	}
</style>
