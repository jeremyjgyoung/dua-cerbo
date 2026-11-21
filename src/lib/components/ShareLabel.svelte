<script lang="ts">
	// The one label that says who can see an item. It is in the same place on every item.
	// It reads the `shares` table, which is empty until accounts exist, so today it
	// always says "Private, only you".
	import { SHARES_OF_ITEM_SQL, SHARE_TABLES, shareText, type ShareRow } from '#lib/data/people.js';
	import { liveQuery } from '#lib/db/live.svelte.js';

	let { itemId }: { itemId: string } = $props();

	const shares = liveQuery<ShareRow>(SHARES_OF_ITEM_SQL, () => [itemId], SHARE_TABLES);
	const shared = $derived(shares.rows.length > 0);
</script>

<span class="label" class:shared>
	{#if shared}
		<svg
			aria-hidden="true"
			width="14"
			height="14"
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			stroke-width="1.4"
		>
			<circle cx="6" cy="8" r="3.5" /><circle cx="10.5" cy="8" r="3.5" />
		</svg>
	{:else}
		<svg
			aria-hidden="true"
			width="13"
			height="13"
			viewBox="0 0 16 16"
			fill="none"
			stroke="currentColor"
			stroke-width="1.6"
			stroke-linecap="round"
		>
			<rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
		</svg>
	{/if}
	{shareText(shares.rows)}
</span>

<style>
	.label {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 30px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		color: var(--ink-2);
	}
	.label.shared {
		border-color: var(--ink);
		background: var(--ink);
		color: #fff;
	}
</style>
