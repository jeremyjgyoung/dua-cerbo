<script lang="ts">
	// The sign beside the words that say who can see something:
	// two rings for shared, a lock for private. It takes the colour of the text.
	let { shared, size = 14 }: { shared: boolean; size?: number } = $props();
</script>

{#if shared}
	<svg
		aria-hidden="true"
		width={size}
		height={size}
		viewBox="0 0 16 16"
		fill="none"
		stroke="currentColor"
		stroke-width="1.4"
	>
		<circle cx="6" cy="8" r="3.5" /><circle cx="10.5" cy="8" r="3.5" />
	</svg>
{:else}
	<!-- The lock is drawn to the edge of its box, so it is one pixel smaller to look the same size. -->
	<svg
		aria-hidden="true"
		width={size - 1}
		height={size - 1}
		viewBox="0 0 16 16"
		fill="none"
		stroke="currentColor"
		stroke-width="1.6"
		stroke-linecap="round"
	>
		<rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />
	</svg>
{/if}
