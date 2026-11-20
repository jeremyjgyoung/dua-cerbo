<script lang="ts">
	import { page } from '$app/state';
	import NotBuilt from '#lib/components/NotBuilt.svelte';
</script>

<NotBuilt
	area="tags"
	title={`#${page.params.name}`}
	note="The Today screen shows everything with one tag: choose the tag in the sidebar."
/>
