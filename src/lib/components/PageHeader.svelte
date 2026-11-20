<script lang="ts">
	// The top of a screen: a mono line of facts, a serif title, and controls at the right.
	import type { Snippet } from 'svelte';

	let { kicker, title, children }: { kicker: string; title: string; children?: Snippet } = $props();
</script>

<div class="head">
	<div>
		<div class="kicker mono">{kicker}</div>
		<h1 class="serif">{title}</h1>
	</div>
	{#if children}<div class="side">{@render children()}</div>{/if}
</div>

<style>
	.head {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		justify-content: space-between;
		gap: 10px 32px;
	}
	.kicker {
		font-size: 12px;
		letter-spacing: 0.04em;
		color: var(--muted);
		text-transform: uppercase;
	}
	h1 {
		margin-top: 6px;
		font-size: 40px;
		line-height: 1.1;
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	.side {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
	}
	@media (max-width: 560px) {
		h1 {
			font-size: 30px;
		}
	}
</style>
