<script lang="ts">
	import { page } from '$app/state';
	import TagsScreen from '#lib/components/TagsScreen.svelte';
</script>

<svelte:head><title>{`#${page.params.name} · Dua Cerbo`}</title></svelte:head>

<TagsScreen name={page.params.name} />
