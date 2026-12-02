<script lang="ts">
	// The row of tabs at the top of every screen of an area that has several, such as Tasks.
	// It reads the same list as the sidebar, so the two always agree.
	import { resolve } from '$app/paths';
	import { AREA_VIEWS, areaById, type AreaId } from '#lib/design/kinds.js';

	let { area, current }: { area: AreaId; current: string } = $props();

	const views = $derived(AREA_VIEWS[area] ?? []);
</script>

<nav class="views" aria-label={`${areaById(area).label} screens`} data-area={area}>
	{#each views as v (v.id)}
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
