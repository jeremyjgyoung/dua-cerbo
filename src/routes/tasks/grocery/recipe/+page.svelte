<script lang="ts">
	// Grocery from a recipe: pick a recipe, say how many you cook for, and tick what to buy.
	// The recipe is a note or a saved item with the tag "recipe", or text that you paste.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import QuietCard from '#lib/components/QuietCard.svelte';
	import {
		GROCERY_SQL,
		GROCERY_TABLES,
		RECIPES_SQL,
		RECIPE_TABLES,
		onListAlready,
		type GroceryRow,
		type RecipeChoice
	} from '#lib/data/grocery.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { amountText, isStaple, parseRecipeText, scaleAmount } from '#lib/grocery/ingredients.js';
	import { sectionFor } from '#lib/grocery/sections.js';

	const choices = liveQuery<RecipeChoice>(RECIPES_SQL, () => [], RECIPE_TABLES);
	const list = liveQuery<GroceryRow>(GROCERY_SQL, () => [], GROCERY_TABLES);

	// Where the recipe is: one of yours, or text pasted here.
	let asked = $state<'mine' | 'text' | null>(null);
	const from = $derived(asked ?? (choices.ready && choices.rows.length === 0 ? 'text' : 'mine'));
	let pickedId = $state(page.url.searchParams.get('recipe') ?? '');
	const picked = $derived(choices.rows.find((c) => c.id === pickedId) ?? choices.rows[0]);
	let pasted = $state('');
	let pastedName = $state('');

	const recipe = $derived(parseRecipeText(from === 'mine' ? (picked?.body ?? '') : pasted));
	// A pasted recipe with no name gets one when it is added: "Pasted recipe", "Pasted recipe 2".
	const title = $derived(from === 'mine' ? (picked?.title ?? '') : pastedName.trim());

	// How many you cook for. Until you change it, it is what the recipe is written for.
	let people = $state<number | null>(null);
	const serves = $derived(people ?? recipe.serves);

	const rows = $derived(
		recipe.ingredients.map((ing, i) => {
			const onList = onListAlready(ing.name, list.rows);
			const staple = isStaple(ing.name);
			return {
				key: `${i} ${ing.name}`,
				name: ing.name,
				amount: scaleAmount(ing.amount, ing.unit, recipe.serves, serves),
				unit: ing.unit,
				section: onList?.section ?? sectionFor(ing.name),
				staple,
				note: onList
					? `Already on the list${onList.amount !== null ? `, ${amountText(onList.amount, onList.unit)}` : ''}. This adds to it.`
					: staple
						? 'Most kitchens have this.'
						: ''
			};
		})
	);
	// What is ticked. A thing most kitchens have starts unticked.
	let choice = $state<Record<string, boolean>>({});
	const isOn = (r: { key: string; staple: boolean }) => choice[r.key] ?? !r.staple;
	const wanted = $derived(rows.filter(isOn));
	let saving = $state(false);
	const PASTE_HINT =
		'Paste the ingredients, one on each line:\n500 g red lentils\n4 carrots\n1 l vegetable stock';

	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (wanted.length === 0 || saving) return;
		saving = true;
		await actions.addRecipe({
			itemId: from === 'mine' ? picked?.id : null,
			title,
			serves,
			things: wanted.map((r) => ({ name: r.name, amount: r.amount, unit: r.unit }))
		});
		await goto(resolve('/tasks/grocery'));
	}
</script>

<svelte:head><title>From a recipe · Dua Cerbo</title></svelte:head>

<QuietCard
	crumb="GROCERY / FROM A RECIPE"
	backHref={resolve('/tasks/grocery')}
	backLabel="Back to Grocery"
	strip="grocery / from a recipe"
	label="Add a recipe to the grocery list"
	onsubmit={add}
	wide
>
	<div class="tabs" role="group" aria-label="Where the recipe is" data-area="tasks">
		<button
			type="button"
			class="btn small"
			class:solid={from === 'mine'}
			class:quiet={from !== 'mine'}
			aria-pressed={from === 'mine'}
			onclick={() => (asked = 'mine')}
		>
			In Media or Notes
		</button>
		<button
			type="button"
			class="btn small"
			class:solid={from === 'text'}
			class:quiet={from !== 'text'}
			aria-pressed={from === 'text'}
			onclick={() => (asked = 'text')}
		>
			Pasted text
		</button>
	</div>

	{#if from === 'mine'}
		{#if choices.rows.length}
			<label class="sr-only" for="r-pick">The recipe</label>
			<select
				id="r-pick"
				class="q-title pick"
				value={picked?.id ?? ''}
				onchange={(e) => {
					pickedId = e.currentTarget.value;
					people = null;
					choice = {};
				}}
			>
				{#each choices.rows as c (c.id)}<option value={c.id}>{c.title}</option>{/each}
			</select>
			<p class="hint mono">
				in {picked?.kind === 'saved' ? 'Media' : 'Notes'} · <span class="tag">#recipe</span> ·
				written for {recipe.serves}
			</p>
		{:else if choices.ready}
			<p class="none">
				No note or saved item has the tag <span class="mono tag">#recipe</span> yet. Give a recipe that
				tag, with its ingredients as a list, and it shows here. Or paste the ingredients.
			</p>
		{/if}
	{:else}
		<label class="sr-only" for="r-name">Name of the recipe</label>
		<input
			id="r-name"
			class="q-title"
			type="text"
			placeholder="Name of the recipe"
			autocomplete="off"
			bind:value={pastedName}
		/>
		<label class="sr-only" for="r-text">The ingredients, one on each line</label>
		<textarea id="r-text" rows="7" placeholder={PASTE_HINT} bind:value={pasted}></textarea>
		<p class="hint">
			The app cannot read a web page yet. Copy the ingredients from the page and paste them here.
		</p>
	{/if}

	{#if rows.length}
		<div class="serves">
			<span class="q-k" id="r-serves">COOKING FOR</span>
			<div class="stepper" role="group" aria-labelledby="r-serves">
				<button
					type="button"
					aria-label="One fewer"
					disabled={serves <= 1}
					onclick={() => (people = Math.max(1, serves - 1))}
				>
					−
				</button>
				<span class="num serif" aria-live="polite">{serves}</span>
				<button
					type="button"
					aria-label="One more"
					disabled={serves >= 24}
					onclick={() => (people = Math.min(24, serves + 1))}
				>
					+
				</button>
			</div>
			<span class="line">
				{serves === recipe.serves
					? 'The amounts are as the recipe gives them.'
					: `The amounts are changed from ${recipe.serves} to ${serves}.`}
			</span>
		</div>

		<div class="things">
			{#each rows as r (r.key)}
				{@const on = isOn(r)}
				<label class="thing" class:off={!on}>
					<input
						type="checkbox"
						checked={on}
						onchange={(e) => (choice[r.key] = e.currentTarget.checked)}
					/>
					<span class="what">
						<span class="name">{r.name}</span>
						{#if r.note}<span class="note">{r.note}</span>{/if}
					</span>
					<span class="amount mono">{amountText(r.amount, r.unit)}</span>
					<span class="sec mono">{r.section}</span>
				</label>
			{/each}
		</div>

		<p class="q-where" aria-live="polite">
			{wanted.length}
			{wanted.length === 1 ? 'thing goes' : 'things go'} on the list, each in its section of the store.{rows.length -
				wanted.length >
			0
				? ` ${rows.length - wanted.length} ${rows.length - wanted.length === 1 ? 'stays' : 'stay'} off.`
				: ''}
		</p>
	{:else if from === 'mine' && picked}
		<p class="none">
			No ingredients were found in “{picked.title}”. Write them in it as a list, one on each line,
			under a heading “Ingredients”.
		</p>
	{/if}

	<div class="q-buttons">
		<button type="submit" class="btn solid" disabled={wanted.length === 0 || saving}>
			{wanted.length === 0 ? 'Nothing to add' : `Add ${wanted.length} to the grocery list`}<span
				class="key"
			>
				↵
			</span>
		</button>
		<a class="q-cancel" href={resolve('/tasks/grocery')}>Cancel</a>
	</div>

	{#snippet fast()}
		For one thing, from any screen: <span class="mono">/grocery oat milk x2</span>
	{/snippet}
</QuietCard>

<style>
	.tabs {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-bottom: 20px;
	}
	.pick {
		font-size: 28px;
		appearance: none;
		cursor: pointer;
	}
	.hint {
		margin-top: 8px;
		font-size: 12px;
		color: var(--muted);
	}
	.tag {
		color: var(--tags-mid);
	}
	.none {
		padding: 12px 14px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-s);
		color: var(--ink-2);
	}
	textarea {
		display: block;
		width: 100%;
		margin-top: 14px;
		padding: 10px 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--ground);
		font-family: var(--mono);
		font-size: 13px;
		resize: vertical;
	}
	.serves {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 10px 14px;
		margin-top: 20px;
	}
	.stepper {
		display: inline-flex;
		align-items: center;
		gap: 4px;
	}
	.stepper button {
		width: 44px;
		height: 44px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		font-size: 18px;
	}
	.stepper button:disabled {
		opacity: 0.4;
	}
	.num {
		min-width: 44px;
		text-align: center;
		font-size: 24px;
		font-weight: 600;
	}
	.line {
		color: var(--ink-2);
	}
	.things {
		margin: 18px -28px 0;
		border-top: 1px solid var(--line-3);
		border-bottom: 1px solid var(--line);
	}
	.thing {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 54px;
		padding: 4px 28px;
		border-top: 1px solid var(--line-3);
		cursor: pointer;
	}
	.thing:first-child {
		border-top: 0;
	}
	.thing.off {
		background: var(--ground);
		color: var(--muted);
	}
	.thing input {
		flex: 0 0 18px;
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--tasks);
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.name {
		display: block;
		font-weight: 500;
	}
	.off .name {
		font-weight: 400;
	}
	.note {
		display: block;
		font-size: 12px;
		color: var(--muted);
	}
	.amount {
		flex: 0 0 76px;
		text-align: right;
		font-size: 12px;
	}
	.sec {
		flex: 0 0 118px;
		padding: 3px 0;
		border-radius: var(--radius-xs);
		background: var(--neutral-tint);
		color: var(--ink-2);
		font-size: 12px;
		text-align: center;
	}
	@media (max-width: 560px) {
		.things {
			margin: 18px -16px 0;
		}
		.thing {
			padding: 4px 16px;
		}
		.sec {
			display: none;
		}
	}
</style>
