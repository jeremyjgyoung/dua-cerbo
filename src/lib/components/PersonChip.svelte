<script lang="ts">
	// A mention of a person: a round chip with the person's initial.
	// Areas use squares. People use circles.
	import { resolve } from '$app/paths';
	import { initial } from '#lib/data/people.js';

	let {
		handle,
		count = undefined,
		small = false,
		link = true
	}: {
		handle: string;
		/** How many items mention this person, if it should be shown. */
		count?: number;
		/** The size used inside a list row. */
		small?: boolean;
		/** False where the chip only shows a mention and should not be a link. */
		link?: boolean;
	} = $props();
</script>

{#snippet inside()}
	<span class="mark" aria-hidden="true">
		{initial(handle)}
	</span>{handle}{#if count !== undefined}<span class="count">{count}</span>{/if}
{/snippet}

{#if link}
	<a
		class="chip mono"
		class:small
		href={resolve('/people/[handle]', { handle })}
		aria-label={`Person ${handle}${count !== undefined ? `, ${count} ${count === 1 ? 'mention' : 'mentions'}` : ''}`}
	>
		{@render inside()}
	</a>
{:else}
	<span class="chip mono" class:small>{@render inside()}</span>
{/if}

<style>
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 30px;
		padding: 0 10px 0 5px;
		border: 1px solid var(--ink-2);
		border-radius: 15px;
		background: var(--panel);
		color: var(--ink);
		font-size: 12px;
		text-decoration: none;
		white-space: nowrap;
	}
	.mark {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		border-radius: 50%;
		background: var(--ink);
		color: #fff;
		font-family: var(--sans);
		font-size: 11px;
		font-weight: 600;
	}
	.count {
		color: var(--muted);
	}
	.chip.small {
		gap: 5px;
		min-height: 24px;
		padding: 0 8px 0 3px;
		border-radius: 12px;
	}
	.small .mark {
		width: 16px;
		height: 16px;
		font-size: 9px;
	}
	a.chip:hover {
		background: var(--neutral-tint);
	}
</style>
