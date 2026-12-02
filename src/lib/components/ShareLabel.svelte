<script lang="ts">
	// The one label that says who can see an item. It is in the same place on every item.
	// It reads the `shares` table, which is empty until accounts exist, so today it
	// always says "Private, only you".
	import { SHARES_OF_ITEM_SQL, SHARE_TABLES, shareText, type ShareRow } from '#lib/data/people.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import ShareIcon from './ShareIcon.svelte';

	let { itemId }: { itemId: string } = $props();

	const shares = liveQuery<ShareRow>(SHARES_OF_ITEM_SQL, () => [itemId], SHARE_TABLES);
	const shared = $derived(shares.rows.length > 0);
</script>

<span class="label" class:shared>
	<ShareIcon {shared} />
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
