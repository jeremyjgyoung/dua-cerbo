<script lang="ts">
	// Grocery: the things to get, in the order of the sections of the store you are in.
	// On a phone it is the same list with bigger rows, for use in the store.
	import { changedTags, tagLine } from '#lib/utils/fields.js';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import Check from '#lib/components/Check.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PlusIcon from '#lib/components/PlusIcon.svelte';
	import AreaViews from '#lib/components/AreaViews.svelte';
	import XIcon from '#lib/components/XIcon.svelte';
	import {
		CURRENT_STORE_SQL,
		GROCERY_SQL,
		GROCERY_TABLES,
		LIST_RECIPES_SQL,
		OWN_STORES_SQL,
		STORE_ORDER_SQL,
		allStores,
		bySection,
		orderOf,
		shownAmount,
		type GroceryRow,
		type ListRecipe
	} from '#lib/data/grocery.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { itemHref } from '#lib/design/links.js';
	import { amountText, parseAmount, parseIngredient } from '#lib/grocery/ingredients.js';
	import { SECTIONS, type Section } from '#lib/grocery/sections.js';

	const items = liveQuery<GroceryRow>(GROCERY_SQL, () => [], GROCERY_TABLES);
	const recipes = liveQuery<ListRecipe>(LIST_RECIPES_SQL, () => [], GROCERY_TABLES);
	const own = liveQuery<{ id: string; name: string }>(OWN_STORES_SQL, () => [], GROCERY_TABLES);
	const current = liveQuery<{ value: string }>(CURRENT_STORE_SQL, () => [], GROCERY_TABLES);

	const stores = $derived(allStores(own.rows));
	const store = $derived(stores.find((s) => s.id === current.rows[0]?.value) ?? stores[0]);
	const saved = liveQuery<{ section: string }>(STORE_ORDER_SQL, () => [store.id], GROCERY_TABLES);
	const order = $derived(orderOf(store.id, saved.rows));
	const groups = $derived(bySection(items.rows, order));
	const basket = $derived(items.rows.filter((i) => i.got_at !== null));
	const open = $derived(items.rows.length - basket.length);
	const countIn = (section: Section) =>
		groups.find((g) => g.section === section)?.items.length ?? 0;
	const changed = $derived(!store.own && saved.rows.length > 0);
	const storeWord = $derived(store.id === 'mine' ? 'your own' : store.name.toLowerCase());

	const recipeChip = (r: GroceryRow) => {
		const names = r.recipes?.split('\n') ?? [];
		return names.length > 1 ? `${names.length} recipes` : (names[0] ?? '');
	};
	const recipeHref = (r: ListRecipe) =>
		r.item_id && (r.kind === 'note' || r.kind === 'saved')
			? itemHref({ kind: r.kind, id: r.item_id })
			: null;

	let draft = $state('');
	async function add(e: SubmitEvent) {
		e.preventDefault();
		const thing = parseIngredient(draft);
		if (!thing) return;
		draft = '';
		await actions.addGrocery({ name: thing.name, amount: thing.amount, unit: thing.unit });
	}
	// A search hit opens the list with its thing marked.
	const marked = $derived(page.url.searchParams.get('item'));
	$effect(() => {
		if (marked && items.ready)
			document.getElementById(`g-${marked}`)?.scrollIntoView({ block: 'center' });
	});

	// One thing at a time can be opened to change its name, its amount and its section.
	// On a phone this is also where a thing is taken off the list.
	let editing = $state<string | null>(null);
	let badAmount = $state(false);
	async function saveEdit(e: SubmitEvent, it: GroceryRow) {
		e.preventDefault();
		const form = e.currentTarget as HTMLFormElement;
		const field = (name: string) =>
			(form.elements.namedItem(name) as HTMLInputElement | HTMLSelectElement).value;
		const amount = parseAmount(field('amount'));
		badAmount = amount === null;
		if (!amount) return;
		const name = field('name').trim();
		const was = amountText(it.amount, it.unit);
		await actions.updateGrocery(it.id, {
			name: name && name !== it.title ? name : undefined,
			// Only an amount that was changed is written: one that came from recipes stays theirs.
			...(amountText(amount.amount, amount.unit) === was ? {} : amount),
			section: field('section'),
			tags: changedTags(field('tags'), it.tags) ?? undefined
		});
		editing = null;
	}
	async function takeOff(id: string) {
		editing = null;
		await actions.removeGrocery(id);
	}
	function saveStoreName(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value && value !== store.name) void actions.renameStore(store.id, value);
	}
	async function removeStore() {
		if (!confirm(`Take away the store "${store.name}" and its order? The list stays.`)) return;
		await actions.removeStore(store.id);
	}

	let newStore = $state('');
	async function addStore(e: SubmitEvent) {
		e.preventDefault();
		if (await actions.addStore(newStore, order)) newStore = '';
	}
</script>

<svelte:head><title>Grocery · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={`${open} to get · ${basket.length} in the basket · from ${recipes.rows.length} ${recipes.rows.length === 1 ? 'recipe' : 'recipes'}`}
	title="Grocery"
>
	<a class="btn" data-area="tasks" href={resolve('/tasks/grocery/recipe')}>
		<PlusIcon />
		From a recipe
	</a>
	<AreaViews area="tasks" current="grocery" />
</PageHeader>

<Bar home="grocery" />

<div class="store" data-area="tasks">
	<span class="k mono" id="store-label">SHOPPING AT</span>
	<div class="choices" role="group" aria-labelledby="store-label">
		{#each stores as s (s.id)}
			<button
				type="button"
				class="btn"
				class:solid={s.id === store.id}
				class:quiet={s.id !== store.id}
				aria-pressed={s.id === store.id}
				onclick={() => actions.setStore(s.id)}
			>
				{s.name}
			</button>
		{/each}
	</div>
	<span class="line">{store.line}</span>
	<a href="#order">Change the order</a>
</div>

<div class="cols" data-sveltekit-reset="false">
	<div class="col main">
		<Panel area="tasks" title={`grocery / in ${storeWord} order`}>
			{#snippet meta()}<span>{open} to get</span>{/snippet}
			{#each groups as g (g.section)}
				<div class="section">
					<span class="n mono" aria-hidden="true">{g.n}</span>
					<h3>{g.section}</h3>
					<span class="mono count">{g.items.length}</span>
				</div>
				{#each g.items as it (it.id)}
					<div class="row" class:marked={it.id === marked} id={`g-${it.id}`}>
						<Check
							checked={false}
							label={`Got: ${it.title}`}
							onchange={() => void actions.setGot(it.id, true)}
						/>
						<span class="name">{it.title}</span>
						{#if it.recipes}<span class="recipe">{recipeChip(it)}</span>{/if}
						{#if it.tags}<span class="tags mono">{tagLine(it.tags)}</span>{/if}
						<span class="qty mono">{shownAmount(it)}</span>
						<label class="sr-only" for={`sec-${it.id}`}>Where {it.title} is in the store</label>
						<select
							id={`sec-${it.id}`}
							class="sec mono"
							value={it.section}
							onchange={(e) => actions.setSection(it.id, e.currentTarget.value)}
						>
							{#each SECTIONS as s (s)}<option value={s}>{s}</option>{/each}
						</select>
						<button
							type="button"
							class="pen"
							aria-label={`Change ${it.title}`}
							aria-expanded={editing === it.id}
							onclick={() => {
								badAmount = false;
								editing = editing === it.id ? null : it.id;
							}}
						>
							<svg
								aria-hidden="true"
								width="13"
								height="13"
								viewBox="0 0 13 13"
								fill="none"
								stroke="currentColor"
								stroke-width="1.4"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								<path d="M2 11l.6-2.6L9.2 1.8l2 2L4.6 10.4zM8 3l2 2" />
							</svg>
						</button>
						<button
							type="button"
							class="x"
							aria-label={`Take ${it.title} off the list`}
							onclick={() => takeOff(it.id)}
						>
							<XIcon />
						</button>
					</div>
					{#if editing === it.id}
						<form class="edit" onsubmit={(e) => saveEdit(e, it)}>
							<label class="sr-only" for={`en-${it.id}`}>Name</label>
							<input id={`en-${it.id}`} class="e-name" name="name" type="text" value={it.title} />
							<label class="sr-only" for={`ea-${it.id}`}>Amount of {it.title}</label>
							<input
								id={`ea-${it.id}`}
								class="e-amount mono"
								name="amount"
								type="text"
								placeholder="amount: 2, 500 g"
								autocapitalize="off"
								aria-invalid={badAmount}
								value={amountText(it.amount, it.unit)}
							/>
							<label class="sr-only" for={`et-${it.id}`}>Tags of {it.title}</label>
							<input
								id={`et-${it.id}`}
								class="e-tags mono"
								name="tags"
								type="text"
								placeholder="#tags"
								autocapitalize="off"
								value={tagLine(it.tags)}
							/>
							<label class="sr-only" for={`es-${it.id}`}>Where it is in the store</label>
							<select id={`es-${it.id}`} class="mono" name="section" value={it.section}>
								{#each SECTIONS as s (s)}<option value={s}>{s}</option>{/each}
							</select>
							<span class="e-buttons" data-area="tasks">
								<button type="submit" class="btn small solid">Save</button>
								<button type="button" class="btn small quiet" onclick={() => (editing = null)}>
									Cancel
								</button>
								<button type="button" class="link" onclick={() => takeOff(it.id)}>
									Take it off the list
								</button>
							</span>
							{#if badAmount}
								<p class="bad" role="alert">
									Write the amount as a number, with a unit if it has one: 2, 500 g, 1 bag.
								</p>
							{/if}
						</form>
					{/if}
				{/each}
			{:else}
				{#if items.ready}
					<p class="empty">
						{basket.length
							? 'Everything is in the basket.'
							: 'Nothing to get. Add something below.'}
					</p>
				{/if}
			{/each}

			{#if basket.length}
				<div class="section basket">
					<h3 class="mono">in the basket · {basket.length}</h3>
					<button type="button" class="link" onclick={() => actions.clearBasket()}>
						Clear the basket
					</button>
				</div>
				{#each basket as it (it.id)}
					<div class="row got" class:marked={it.id === marked} id={`g-${it.id}`}>
						<Check
							checked
							label={`Got: ${it.title}`}
							onchange={() => void actions.setGot(it.id, false)}
						/>
						<span class="name">{it.title}</span>
						<span class="qty mono">{shownAmount(it)}</span>
					</div>
				{/each}
			{/if}

			<form class="add" onsubmit={add}>
				<label class="sr-only" for="g-add">Add to the grocery list</label>
				<input
					id="g-add"
					type="text"
					placeholder="Add: oat milk x2"
					autocomplete="off"
					autocapitalize="off"
					bind:value={draft}
				/>
				<button type="submit" class="btn solid" data-area="tasks" disabled={!draft.trim()}>
					Add
				</button>
			</form>
		</Panel>
	</div>

	<div class="col side">
		<Panel area="tasks" title="grocery / from recipes">
			{#snippet meta()}<span>{recipes.rows.length} on the list</span>{/snippet}
			{#each recipes.rows as r (r.title)}
				{@const href = recipeHref(r)}
				<div class="recipe-row">
					<span class="what">
						{#if href}<a {href}>{r.title}</a>{:else}<span class="title">{r.title}</span>{/if}
						<span class="mono meta">
							{r.things}
							{r.things === 1 ? 'thing' : 'things'}{r.serves ? ` · for ${r.serves}` : ''}{r.kind ===
							'saved'
								? ' · in Media'
								: r.kind === 'note'
									? ' · in Notes'
									: ''}
						</span>
					</span>
					<button
						type="button"
						class="quiet-btn"
						aria-label={`Take ${r.title} off the list`}
						onclick={() => actions.takeOffRecipe(r.title)}
					>
						Take off
					</button>
				</div>
			{:else}
				{#if recipes.ready}<p class="empty">No recipe is on the list.</p>{/if}
			{/each}
			<div class="foot">
				<span>A thing that two recipes need is on the list once, with both amounts added.</span>
				<a class="btn small" data-area="tasks" href={resolve('/tasks/grocery/recipe')}>
					Add a recipe
				</a>
			</div>
		</Panel>

		<Panel
			area="tasks"
			id="order"
			title={`grocery / ${store.id === 'mine' ? 'my own order' : `order at ${store.name}`}`}
		>
			{#snippet meta()}<span>first to last</span>{/snippet}
			<ol class="order">
				{#each order as s, i (s)}
					{@const n = countIn(s)}
					<li>
						<span class="n mono" aria-hidden="true">{i + 1}</span>
						<span class="what">{s}</span>
						{#if n}<span class="mono meta">{n} to get</span>{/if}
						<button
							type="button"
							class="icon"
							aria-label={`Move ${s} earlier`}
							disabled={i === 0}
							onclick={() => actions.moveStoreSection(store.id, order, s, -1)}
						>
							<svg
								aria-hidden="true"
								width="12"
								height="12"
								viewBox="0 0 12 12"
								fill="none"
								stroke="currentColor"
								stroke-width="1.8"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								<path d="M2 8l4-4 4 4" />
							</svg>
						</button>
						<button
							type="button"
							class="icon"
							aria-label={`Move ${s} later`}
							disabled={i === order.length - 1}
							onclick={() => actions.moveStoreSection(store.id, order, s, 1)}
						>
							<svg
								aria-hidden="true"
								width="12"
								height="12"
								viewBox="0 0 12 12"
								fill="none"
								stroke="currentColor"
								stroke-width="1.8"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								<path d="M2 4l4 4 4-4" />
							</svg>
						</button>
					</li>
				{/each}
			</ol>
			<div class="foot stack">
				<p>
					Each store starts with its usual layout. Shops differ, so move a section until the order
					matches yours. The list follows.
				</p>
				{#if store.own}
					<div class="own-store">
						{#key store.id}
							<label for="g-store-name">Name of this store</label>
							<input
								id="g-store-name"
								type="text"
								value={store.name}
								onblur={saveStoreName}
								onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
							/>
						{/key}
						<button type="button" class="link" onclick={removeStore}>Take this store away</button>
					</div>
				{/if}
				<div class="row-buttons">
					{#if changed}
						<button
							type="button"
							class="btn small"
							data-area="tasks"
							onclick={() => actions.resetOrder(store.id)}
						>
							Back to the usual order
						</button>
					{/if}
					<form class="new-store" onsubmit={addStore}>
						<label class="sr-only" for="g-store">Name of a new store</label>
						<input
							id="g-store"
							type="text"
							placeholder="Add a store: its name, then Enter"
							autocomplete="off"
							bind:value={newStore}
						/>
					</form>
				</div>
			</div>
		</Panel>
	</div>
</div>

<style>
	.store {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 16px;
		margin-top: var(--gap);
		padding: 10px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--panel);
	}
	.k {
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.line {
		flex: 1 1 320px;
		min-width: 0;
		color: var(--ink-2);
	}
	.main {
		flex: 1.7 1 520px;
	}
	.side {
		flex: 1 1 320px;
	}
	.section {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 34px;
		padding: 0 14px;
		border-top: 1px solid var(--line);
		background: var(--ground);
	}
	.section:first-child {
		border-top: 0;
	}
	.n {
		flex: 0 0 20px;
		height: 20px;
		border-radius: 5px;
		background: var(--tasks-tint);
		color: var(--tasks-dark);
		font-size: 11px;
		line-height: 20px;
		text-align: center;
	}
	h3 {
		font-size: 13px;
		font-weight: 600;
	}
	.count {
		margin-left: auto;
		font-size: 12px;
		color: var(--muted);
	}
	.basket {
		justify-content: space-between;
		min-height: 44px;
		padding-right: 8px;
	}
	.basket h3 {
		font-size: 12px;
		font-weight: 500;
		color: var(--ink-2);
	}
	.link {
		min-height: 36px;
		padding: 0 8px;
		border: 0;
		background: none;
		color: var(--tasks-dark);
		font: inherit;
		font-weight: 600;
	}
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 46px;
		padding: 0 8px 0 14px;
		border-top: 1px solid var(--line-3);
	}
	.name {
		flex: 1;
		min-width: 0;
	}
	.row.marked {
		background: var(--tasks-tint);
	}
	.got {
		padding-right: 14px;
		color: var(--muted);
	}
	.got .name {
		text-decoration: line-through;
	}
	.recipe {
		max-width: 200px;
		padding: 2px 8px;
		border-radius: var(--radius-xs);
		background: var(--saved-tint);
		color: var(--saved-dark);
		font-size: 12px;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.qty {
		flex: 0 0 64px;
		text-align: right;
		font-size: 12px;
		color: var(--ink-2);
	}
	.sec {
		flex: 0 0 auto;
		max-width: 128px;
		min-height: 30px;
		padding: 0 4px;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		background: transparent;
		color: var(--muted);
		font-size: 12px;
	}
	.sec:hover,
	.sec:focus {
		border-color: var(--line);
	}
	.edit {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 10px 14px 12px 44px;
		border-top: 1px dashed var(--dash);
		background: var(--tasks-wash);
	}
	.edit input,
	.edit select {
		min-width: 0;
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.e-name {
		flex: 2 1 160px;
	}
	.e-amount {
		flex: 1 1 110px;
		font-size: 13px;
	}
	.e-tags {
		flex: 1 1 110px;
		font-size: 13px;
	}
	.row .tags {
		font-size: 12px;
		color: var(--muted);
	}
	.e-amount[aria-invalid='true'] {
		border-color: var(--journal-dark);
	}
	.edit select {
		flex: 1 1 130px;
		font-size: 12px;
	}
	.e-buttons {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		flex-basis: 100%;
	}
	.bad {
		flex-basis: 100%;
		font-size: 13px;
		color: var(--journal-dark);
	}
	.own-store {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
	}
	.own-store input {
		flex: 1 1 140px;
		min-width: 0;
		min-height: 36px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.pen,
	.x,
	.icon {
		flex: 0 0 34px;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 34px;
		padding: 0;
		border-radius: var(--radius-s);
		color: var(--ink-2);
	}
	.pen,
	.x {
		border: 0;
		background: none;
	}
	.pen:hover,
	.pen[aria-expanded='true'] {
		color: var(--tasks-dark);
		background: var(--tasks-tint);
	}
	.icon {
		border: 1px solid var(--line);
		background: var(--panel);
		color: var(--ink);
	}
	.icon:disabled {
		opacity: 0.35;
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
	.add {
		display: flex;
		gap: 8px;
		padding: 10px 14px;
		border-top: 1px solid var(--line);
		background: var(--ground);
	}
	.add input {
		flex: 1;
		min-width: 0;
		min-height: 44px;
		padding: 0 12px;
		border: 2px solid var(--tasks);
		border-radius: var(--radius);
		background: var(--panel);
		font-family: var(--mono);
	}
	.recipe-row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 60px;
		padding: 6px 8px 6px 14px;
		border-top: 1px solid var(--line-3);
	}
	.recipe-row:first-of-type {
		border-top: 0;
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.recipe-row a,
	.title {
		color: var(--ink);
		font-weight: 500;
	}
	.meta {
		font-size: 12px;
		color: var(--muted);
	}
	.recipe-row .meta {
		display: block;
	}
	.quiet-btn {
		min-height: 36px;
		padding: 0 10px;
		border: 0;
		border-radius: var(--radius-s);
		background: none;
		color: var(--ink-2);
	}
	.quiet-btn:hover {
		background: var(--neutral-tint);
	}
	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
		padding: 12px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
		font-size: 13px;
	}
	.foot > span {
		flex: 1 1 180px;
	}
	.foot.stack {
		display: block;
	}
	.order {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.order li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		padding: 0 8px 0 14px;
		border-top: 1px solid var(--line-3);
	}
	.order li:first-child {
		border-top: 0;
	}
	.row-buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 10px;
	}
	.new-store {
		flex: 1 1 200px;
	}
	.new-store input {
		width: 100%;
		min-height: 32px;
		padding: 0 10px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-s);
		background: transparent;
	}
	/* In the store, on a phone: bigger rows, and only what you need to tick things off. */
	@media (max-width: 560px) {
		.row {
			min-height: 54px;
			font-size: 16px;
		}
		.sec,
		.x,
		.recipe {
			display: none;
		}
		/* The pen stays: it opens the name, the amount, the section, and "take it off the list". */
		.row {
			padding-right: 6px;
		}
		.pen {
			flex-basis: 44px;
			height: 44px;
		}
		.edit {
			padding-left: 14px;
		}
		.qty {
			flex-basis: auto;
			font-size: 13px;
		}
		.section {
			background: var(--tasks-tint);
			color: var(--tasks-dark);
		}
		.section .n {
			background: var(--tasks);
			color: #fff;
		}
		.choices {
			display: grid;
			grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
			width: 100%;
		}
		.choices .btn {
			padding: 0 6px;
		}
	}
</style>
