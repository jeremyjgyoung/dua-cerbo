<script lang="ts">
	import { page } from '$app/state';
	import NotBuilt from '#lib/components/NotBuilt.svelte';
</script>

<NotBuilt
	area="today"
	title={`@${page.params.handle}`}
	note="Mentions are already saved and searchable. The page for a person is being designed first."
/>
