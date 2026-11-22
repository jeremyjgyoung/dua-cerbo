<script lang="ts">
	// Grocery: the things to get, in the order of the sections of the store you are in.
	// On a phone it is the same list with bigger rows, for use in the store.
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import Check from '#lib/components/Check.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import TaskViews from '#lib/components/TaskViews.svelte';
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
		type GroceryRow,
		type ListRecipe
	} from '#lib/data/grocery.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { itemHref } from '#lib/design/links.js';
	import { amountText, parseIngredient } from '#lib/grocery/ingredients.js';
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
	let newStore = $state('');
	async function addStore(e: SubmitEvent) {
		e.preventDefault();
		if (await actions.addStore(newStore, order)) newStore = '';
	}
</script>

<PageHeader
	kicker={`${open} to get · ${basket.length} in the basket · from ${recipes.rows.length} ${recipes.rows.length === 1 ? 'recipe' : 'recipes'}`}
	title="Grocery"
>
	<a class="btn" data-area="tasks" href={resolve('/tasks/grocery/recipe')}>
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
		From a recipe
	</a>
	<TaskViews current="grocery" />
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
					<div class="row">
						<Check
							checked={false}
							label={`Got: ${it.title}`}
							onchange={() => void actions.setGot(it.id, true)}
						/>
						<span class="name">{it.title}</span>
						{#if it.recipes}<span class="recipe">{recipeChip(it)}</span>{/if}
						<span class="qty mono">{amountText(it.amount, it.unit)}</span>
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
							class="x"
							aria-label={`Take ${it.title} off the list`}
							onclick={() => actions.removeGrocery(it.id)}
						>
							<svg
								aria-hidden="true"
								width="10"
								height="10"
								viewBox="0 0 10 10"
								fill="none"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linecap="round"
							>
								<path d="M2 2l6 6M8 2l-6 6" />
							</svg>
						</button>
					</div>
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
					<div class="row got">
						<Check
							checked
							label={`Got: ${it.title}`}
							onchange={() => void actions.setGot(it.id, false)}
						/>
						<span class="name">{it.title}</span>
						<span class="qty mono">{amountText(it.amount, it.unit)}</span>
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
								? ' · in Saved'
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
	.x {
		border: 0;
		background: none;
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
		.row {
			padding-right: 14px;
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
