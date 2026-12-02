<script lang="ts">
	// How long since the last time, against the wait the alert allows: the two as words,
	// and a bar that is full when the alert comes.
	import type { Status } from '#lib/data/trackers.js';

	let { status }: { status: Status } = $props();
</script>

<div class="words mono">
	<span class="so-far">{status.sinceText}</span><span>{status.ofText}</span>
</div>
<div
	class="track"
	role="img"
	aria-label={status.ofText ? `${status.sinceText} ${status.ofText}` : status.sinceText}
>
	<span class:over={status.over} style:width="{status.percent}%"></span>
</div>

<style>
	.words {
		display: flex;
		justify-content: space-between;
		gap: 8px;
		font-size: 11px;
		color: var(--muted);
	}
	.so-far {
		color: var(--ink);
	}
	.track {
		height: 8px;
		margin-top: 5px;
		border-radius: 4px;
		background: var(--neutral-tint);
		overflow: hidden;
	}
	.track span {
		display: block;
		height: 100%;
		background: var(--trackers);
	}
	.track span.over {
		background: var(--journal);
	}
</style>
