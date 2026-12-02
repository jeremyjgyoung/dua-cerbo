<script lang="ts">
	// The space that is open, and the way to another one. It sits under the app's name in the
	// sidebar, and at the top of the screen where the sidebar is a bar at the bottom.
	// Areas use small squares and people use circles. A space is a larger square with its letter.
	import { resolve } from '$app/paths';
	import { spaceText, type SpaceRow } from '#lib/data/spaces.js';
	import { liveSpaces } from '#lib/spaces/live.svelte.js';
	import { spaceSwitch } from '#lib/spaces/switch.svelte.js';
	import SpaceMark from './SpaceMark.svelte';

	const spaces = liveSpaces();
	const open = $derived(spaces.open);

	let shown = $state(false);
	let root = $state<HTMLElement>();
	const menuId = $props.id();

	function pick(s: SpaceRow) {
		shown = false;
		if (!s.open) void spaceSwitch.to(s.id);
	}

	function onpointerdown(e: PointerEvent) {
		if (shown && root && !root.contains(e.target as Node)) shown = false;
	}

	function onkeydown(e: KeyboardEvent) {
		if (e.key !== 'Escape' || !shown) return;
		e.stopPropagation();
		shown = false;
		root?.querySelector<HTMLElement>('.current')?.focus();
	}
</script>

<svelte:window {onpointerdown} />

{#if open}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div class="switch" bind:this={root} {onkeydown}>
		<button
			type="button"
			class="current"
			aria-expanded={shown}
			aria-controls={menuId}
			aria-label={`Space: ${open.name}. Open another space`}
			onclick={() => (shown = !shown)}
		>
			<SpaceMark name={open.name} />
			<span class="names">
				<span class="k mono">SPACE</span>
				<span class="name">{open.name}</span>
			</span>
			<svg
				aria-hidden="true"
				width="14"
				height="14"
				viewBox="0 0 16 16"
				fill="none"
				stroke="currentColor"
				stroke-width="1.6"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path d="M5 6.5 8 3.5l3 3M5 9.5l3 3 3-3" />
			</svg>
		</button>

		{#if shown}
			<div class="menu" id={menuId}>
				<div class="heading mono">YOUR SPACES</div>
				{#each spaces.rows as s (s.id)}
					<button
						type="button"
						class="row"
						aria-current={s.open ? 'true' : undefined}
						onclick={() => pick(s)}
					>
						<SpaceMark name={s.name} hollow={!s.open} />
						<span class="names">
							<span class="name">{s.name}</span>
							<span class="what mono">{spaceText(s)}</span>
						</span>
						{#if s.open}<span class="here mono">OPEN</span>{/if}
					</button>
				{/each}
				<div class="links">
					<a href={resolve('/spaces') + '?new'} onclick={() => (shown = false)}>New space</a>
					<a href={resolve('/spaces')} onclick={() => (shown = false)}>All spaces</a>
				</div>
			</div>
		{/if}
	</div>
{/if}

<style>
	.switch {
		position: relative;
	}
	.current {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 48px;
		padding: 6px 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		color: var(--muted);
		text-align: left;
	}
	.current:hover,
	.current[aria-expanded='true'] {
		border-color: var(--ink-2);
	}
	.names {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.k {
		font-size: 10px;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.name {
		overflow: hidden;
		color: var(--ink);
		font-weight: 600;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.menu {
		position: absolute;
		z-index: 20;
		top: calc(100% + 4px);
		left: 0;
		width: max(100%, 272px);
		max-width: calc(100vw - 32px);
		padding: 6px;
		border: 1px solid var(--ink-2);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.heading {
		padding: 6px 8px;
		font-size: 11px;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 100%;
		min-height: 48px;
		padding: 6px 8px;
		border: 0;
		border-radius: var(--radius-xs);
		background: none;
		text-align: left;
	}
	.row:hover {
		background: var(--neutral-tint);
	}
	.what {
		overflow: hidden;
		font-size: 11px;
		color: var(--muted);
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.here {
		font-size: 10px;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.links {
		display: flex;
		gap: 16px;
		margin-top: 6px;
		padding: 4px 8px 2px;
		border-top: 1px solid var(--line-3);
	}
	.links a {
		display: inline-flex;
		align-items: center;
		min-height: 36px;
		color: var(--ink-2);
	}
	.links a:hover {
		color: var(--ink);
	}
</style>
