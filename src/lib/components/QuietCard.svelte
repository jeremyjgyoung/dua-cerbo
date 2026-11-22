<script lang="ts">
	// The frame of a quiet "new" screen: a mono line that says where you are, a way back,
	// one card with a tinted strip, and a line under it for the faster way.
	// The pieces inside use the global q- classes in app.css.
	import type { Snippet } from 'svelte';
	import type { AreaId } from '#lib/design/kinds.js';

	let {
		area = 'tasks',
		crumb,
		backHref,
		backLabel,
		strip,
		label,
		onsubmit,
		children,
		fast = undefined,
		wide = false
	}: {
		area?: AreaId;
		/** "PROJECTS / NEW PROJECT" */
		crumb: string;
		backHref: string;
		backLabel: string;
		/** The text in the tinted strip, such as "project / new". */
		strip: string;
		/** The name of the form for a screen reader. */
		label: string;
		onsubmit: (e: SubmitEvent) => void;
		children: Snippet;
		/** The line under the card: the bar command that does the same. */
		fast?: Snippet;
		wide?: boolean;
	} = $props();
</script>

<div class="page" class:wide data-area={area}>
	<div class="top">
		<h1 class="mono">{crumb}</h1>
		<a href={backHref}>{backLabel}</a>
	</div>

	<form class="card" aria-label={label} {onsubmit}>
		<div class="strip mono"><span class="square" aria-hidden="true"></span>{strip}</div>
		<div class="body">{@render children()}</div>
	</form>

	{#if fast}<p class="fast">{@render fast()}</p>{/if}
</div>

<style>
	.page {
		max-width: 720px;
		margin: 0 auto;
	}
	.page.wide {
		max-width: 760px;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 24px;
		min-height: 40px;
	}
	h1 {
		font-size: 12px;
		font-weight: 400;
		letter-spacing: 0.04em;
		color: var(--muted);
	}
	.top a {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		color: var(--ink-2);
	}
	.card {
		margin-top: 56px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--panel);
		overflow: hidden;
	}
	.strip {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 9px 16px;
		background: var(--a-tint);
		color: var(--a-dark);
		font-size: 12px;
	}
	.square {
		flex: 0 0 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--a);
	}
	.body {
		padding: 28px 28px 24px;
	}
	.fast {
		margin: 16px 2px 0;
		font-size: 13px;
		color: var(--muted);
	}
	.fast :global(.mono) {
		font-size: 12px;
		color: var(--ink);
	}
	@media (max-width: 560px) {
		.card {
			margin-top: 20px;
		}
		.body {
			padding: 20px 16px;
		}
	}
</style>
