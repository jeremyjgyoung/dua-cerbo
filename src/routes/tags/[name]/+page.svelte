<script lang="ts">
	import { page } from '$app/state';
	import TagsScreen from '#lib/components/TagsScreen.svelte';
</script>

<TagsScreen name={page.params.name} />
