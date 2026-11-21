<script lang="ts">
	// New journal entry: one quiet card for today. The same entry as on the Journal screen:
	// there is one entry for each day, so writing again goes into the same one.
	import { resolve } from '$app/paths';
	import EntryEditor from '#lib/components/EntryEditor.svelte';
	import { ENTRY_SQL, JOURNAL_TABLES, yearBefore, type EntryRow } from '#lib/data/journal.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';

	const today = $derived(clock.today);
	const before = liveQuery<EntryRow>(ENTRY_SQL, () => [yearBefore(today)], JOURNAL_TABLES);
</script>

<svelte:head><title>New entry · Dua Cerbo</title></svelte:head>

<div class="page" data-area="journal">
	<div class="top">
		<h1 class="mono">JOURNAL / NEW ENTRY</h1>
		<a href={resolve('/journal')}>Back to Journal</a>
	</div>

	<div class="card">
		<div class="strip mono"><span class="square" aria-hidden="true"></span>journal / today</div>
		{#key today}
			<EntryEditor day={today} large />
		{/key}
		<div class="buttons">
			<a class="btn solid" href={resolve('/journal')}>Done</a>
		</div>
	</div>

	{#if before.rows[0]?.body}
		<p class="ago serif">
			<span class="mono">ON THIS DAY, {yearBefore(today).slice(0, 4)}</span><br />
			{before.rows[0].body}
		</p>
	{/if}
</div>

<style>
	.page {
		max-width: 720px;
		margin: 0 auto;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 24px;
		min-height: 40px;
	}
	h1 {
		font-size: 12px;
		font-weight: 400;
		letter-spacing: 0.04em;
		color: var(--muted);
	}
	.top a {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		color: var(--ink-2);
	}
	.card {
		margin-top: 40px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--panel);
		overflow: hidden;
	}
	.strip {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 9px 16px;
		background: var(--journal-tint);
		color: var(--journal-dark);
		font-size: 12px;
	}
	.square {
		width: 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--journal);
	}
	.buttons {
		padding: 0 36px 24px;
	}
	.buttons .btn {
		min-height: 44px;
		padding: 0 18px;
	}
	.ago {
		margin: 20px 2px 0;
		font-style: italic;
		font-size: 15px;
		line-height: 1.55;
		color: var(--ink-2);
	}
	.ago .mono {
		font-style: normal;
		font-size: 12px;
		color: var(--muted);
	}
	@media (max-width: 560px) {
		.card {
			margin-top: 16px;
		}
		.buttons {
			padding: 0 20px 20px;
		}
	}
</style>
