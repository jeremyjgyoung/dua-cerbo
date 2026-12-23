<script lang="ts">
	// New clip: something to buy later. A link, what it is, its price, and a few details.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import QuietCard from '#lib/components/QuietCard.svelte';
	import { parsePrice, type BuyState } from '#lib/data/buy.js';
	import { hostOf } from '#lib/data/saved.js';

	let url = $state('');
	let name = $state('');
	let priceIn = $state('');
	let sure = $state<BuyState>('thinking');
	let by = $state('');
	let who = $state('');
	let tagText = $state('');
	let note = $state('');
	let saving = $state(false);

	const price = $derived(parsePrice(priceIn));
	const shop = $derived(url.trim() ? hostOf(url.trim()) : '');
	const tags = $derived(
		tagText
			.split(/[\s,]+/)
			.map((t) => t.replace(/^#/, '').toLowerCase())
			.filter(Boolean)
	);
	const people = $derived(
		who
			.split(/[\s,]+/)
			.map((p) => p.replace(/^@/, '').toLowerCase())
			.filter(Boolean)
	);
	const ready = $derived(name.trim() !== '' || shop !== '');
	const where = $derived(
		`Goes to To buy, under ${sure === 'decided' ? 'decided' : 'thinking it over'}. ` +
			(by
				? 'It shows on your day when that day comes.'
				: 'It stays off your day until you give it a date.')
	);
	const command = $derived(
		[
			'/buy',
			name.trim().toLowerCase() || 'what it is',
			priceIn.trim() && price ? priceIn.trim() : '',
			url.trim() ? 'the-link' : '',
			...tags.map((t) => '#' + t),
			...people.map((p) => '@' + p)
		]
			.filter(Boolean)
			.join(' ')
	);

	async function clip(e: SubmitEvent) {
		e.preventDefault();
		if (!ready || saving) return;
		saving = true;
		const id = await actions.addBuy({
			title: name,
			url: url.trim() || null,
			priceCents: price?.cents,
			currency: price?.currency,
			state: sure,
			dueDay: by || null,
			tags,
			people,
			note
		});
		await goto(resolve('/tasks/buy') + (id ? `?item=${id}` : ''));
	}
</script>

<svelte:head><title>New clip · Dua Cerbo</title></svelte:head>

<QuietCard
	crumb="TO BUY / NEW CLIP"
	backHref={resolve('/tasks/buy')}
	backLabel="Back to To buy"
	strip="to buy / new clip"
	label="New clip"
	onsubmit={clip}
>
	<label class="q-k" for="c-link">LINK</label>
	<input
		id="c-link"
		class="link mono"
		type="url"
		placeholder="Paste a link, or leave it empty"
		autocomplete="off"
		bind:value={url}
	/>
	<p class="hint">
		{#if shop}
			The link is kept, and the shop is {shop}. The app cannot read the page yet, so type the name
			and the price.
		{:else}
			The app cannot read a page yet, so type the name and the price. The link is kept.
		{/if}
	</p>

	<label class="sr-only" for="c-title">What is it?</label>
	<!-- svelte-ignore a11y_autofocus -->
	<input
		id="c-title"
		class="q-title"
		type="text"
		placeholder="What is it?"
		autocomplete="off"
		autofocus
		bind:value={name}
	/>

	<div class="q-pills">
		<label class="q-pill" class:unset={!price}>
			<span class="q-k">PRICE</span>
			<input class="short" type="text" inputmode="decimal" placeholder="$0" bind:value={priceIn} />
		</label>
		<label class="q-pill">
			<span class="q-k">HOW SURE</span>
			<select bind:value={sure}>
				<option value="thinking">Thinking it over</option>
				<option value="decided">Decided</option>
			</select>
		</label>
		<label class="q-pill" class:unset={!by}>
			<span class="q-k">BUY BY</span>
			<input type="date" bind:value={by} />
		</label>
		<label class="q-pill" class:unset={people.length === 0}>
			<span class="q-k">FOR</span>
			<input class="short" type="text" placeholder="@name" autocapitalize="off" bind:value={who} />
		</label>
		<label class="q-pill" class:unset={tags.length === 0}>
			<span class="q-k">TAGS</span>
			<input
				class="tags"
				type="text"
				placeholder="#tag"
				autocapitalize="off"
				bind:value={tagText}
			/>
		</label>
	</div>

	<label class="sr-only" for="c-note">Note</label>
	<input
		id="c-note"
		class="q-line"
		type="text"
		placeholder="A note, if you want one"
		autocomplete="off"
		bind:value={note}
	/>

	<p class="q-where" aria-live="polite">{where}</p>

	<div class="q-buttons">
		<button type="submit" class="btn solid" disabled={!ready || saving}>
			Clip it<span class="key">↵</span>
		</button>
		<a class="q-cancel" href={resolve('/tasks/buy')}>Cancel</a>
	</div>

	{#snippet fast()}Faster, from any screen: <span class="mono">{command}</span>{/snippet}
</QuietCard>

<style>
	.link {
		display: block;
		width: 100%;
		min-height: 44px;
		margin-top: 4px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--ground);
		font-size: 13px;
	}
	.hint {
		margin: 8px 0 20px;
		font-size: 13px;
		color: var(--muted);
	}
	.short {
		width: 84px;
	}
</style>
