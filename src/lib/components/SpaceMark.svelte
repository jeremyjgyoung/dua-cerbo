<script lang="ts">
	// The square with a space's letter. Areas use small squares and people use circles:
	// a space is a larger square. It is filled for the space that is open.
	import { spaceMark } from '#lib/data/spaces.js';

	let {
		name,
		hollow = false,
		large = false
	}: { name: string; hollow?: boolean; large?: boolean } = $props();
</script>

<span class="mark" class:hollow class:large aria-hidden="true">{spaceMark(name)}</span>

<style>
	.mark {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		width: 26px;
		height: 26px;
		border: 1.5px solid var(--ink);
		border-radius: var(--radius-xs);
		background: var(--ink);
		color: #fff;
		font-size: 12px;
		font-weight: 600;
	}
	.mark.hollow {
		background: transparent;
		color: var(--ink);
	}
	.mark.large {
		width: 34px;
		height: 34px;
		border-radius: var(--radius-s);
		font-size: inherit;
	}
</style>
