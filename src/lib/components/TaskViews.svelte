<script lang="ts">
	// The row of tabs at the top of every screen under Tasks.
	// It reads the same list as the sidebar, so the two always agree.
	import { resolve } from '$app/paths';
	import { TASK_VIEWS } from '#lib/design/kinds.js';

	let { current }: { current: string } = $props();
</script>

<nav class="views" aria-label="Tasks screens" data-area="tasks">
	{#each TASK_VIEWS as v (v.id)}
		<a
			class="btn"
			class:solid={v.id === current}
			class:quiet={v.id !== current}
			href={resolve(v.route as '/')}
			aria-current={v.id === current ? 'page' : undefined}
		>
			{v.label}
		</a>
	{/each}
</nav>

<style>
	.views {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
</style>
