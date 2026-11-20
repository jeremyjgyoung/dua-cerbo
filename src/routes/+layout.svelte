<script lang="ts">
	// The app shell: opens the database, then shows the sidebar and the current screen.
	import '@fontsource-variable/inter';
	import '@fontsource-variable/source-serif-4';
	import '@fontsource-variable/source-serif-4/wght-italic.css';
	import '@fontsource-variable/jetbrains-mono';
	import '../app.css';

	import { onMount } from 'svelte';
	import favicon from '#lib/assets/favicon.svg';
	import { bar } from '#lib/bar/state.svelte.js';
	import Sidebar from '#lib/components/Sidebar.svelte';
	import { db, device, openDb, resetAll, takeOver, type OpenResult } from '#lib/db/index.js';
	import { clearAll, hasSample, seedOnce } from '#lib/db/seed.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	let status = $state<'opening' | 'ready' | 'elsewhere' | 'error'>('opening');
	let persistent = $state(true);
	let message = $state('');
	let sample = $state(false);

	const onTakenOver = () => {
		status = 'elsewhere';
	};

	async function settle(result: OpenResult) {
		if (result.status === 'ready') {
			persistent = result.persistent;
			await seedOnce(db(), device());
			sample = await hasSample(db());
			status = 'ready';
		} else if (result.status === 'elsewhere') {
			status = 'elsewhere';
		} else {
			message = result.message;
			status = 'error';
		}
	}

	async function open() {
		status = 'opening';
		await settle(await openDb(onTakenOver));
	}

	async function useHere() {
		status = 'opening';
		await settle(await takeOver(onTakenOver));
	}

	async function clearSample() {
		if (
			!confirm(
				'Remove the sample data? Everything in the app is deleted, including anything you added. This cannot be undone.'
			)
		)
			return;
		await clearAll(db());
		sample = false;
	}

	function onkeydown(e: KeyboardEvent) {
		if (status !== 'ready') return;
		const el = e.target as HTMLElement | null;
		const typing =
			!!el &&
			(el.tagName === 'INPUT' ||
				el.tagName === 'TEXTAREA' ||
				el.tagName === 'SELECT' ||
				el.isContentEditable);
		if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
			e.preventDefault();
			bar.focus();
		} else if (e.key === '/' && !typing && !e.metaKey && !e.ctrlKey && !e.altKey) {
			e.preventDefault();
			if (bar.text === '') bar.text = '/';
			bar.focus();
		}
	}

	onMount(() => {
		// In development, `__duaCerbo.reset()` in the console brings back the first-run state.
		if (import.meta.env.DEV)
			(window as unknown as { __duaCerbo: unknown }).__duaCerbo = { reset: resetAll };
		clock.start();
		void open();
		return () => clock.stop();
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
	<title>Dua Cerbo</title>
</svelte:head>

<svelte:window {onkeydown} />

{#if status === 'ready'}
	<div class="app">
		<Sidebar {persistent} {sample} onclear={clearSample} />
		<main>
			{#if !persistent}
				<p class="banner" role="status">
					This browser gave the app no storage, so nothing you add is saved after you close the tab.
					This happens in private windows.
				</p>
			{/if}
			{@render children()}
		</main>
	</div>
{:else}
	<div class="gate">
		<div class="card">
			<div class="brand serif">Dua Cerbo</div>
			{#if status === 'opening'}
				<p role="status">Opening your data…</p>
				<p class="detail">The first time, this also sets up some sample data.</p>
			{:else if status === 'elsewhere'}
				<h1 class="serif">Open in another tab</h1>
				<p>Dua Cerbo can use its data in one tab at a time. It is open in another tab or window.</p>
				<button type="button" class="btn solid" data-area="today" onclick={useHere}>
					Use it here
				</button>
			{:else}
				<h1 class="serif">The data could not be opened</h1>
				<p>Nothing was deleted. You can try again.</p>
				<p class="mono detail">{message}</p>
				<button type="button" class="btn solid" data-area="today" onclick={open}>Try again</button>
			{/if}
		</div>
	</div>
{/if}

<style>
	.app {
		display: grid;
		grid-template-columns: 232px minmax(0, 1fr);
		min-height: 100vh;
	}
	main {
		min-width: 0;
		padding: 28px 36px 40px;
	}
	.banner {
		margin: 0 0 16px;
		padding: 10px 14px;
		border: 1px solid var(--journal);
		border-radius: var(--radius-s);
		background: var(--journal-tint);
		color: var(--journal-dark);
	}
	.gate {
		display: grid;
		place-items: center;
		min-height: 100vh;
		padding: 24px;
	}
	.card {
		display: grid;
		gap: 14px;
		justify-items: start;
		max-width: 420px;
	}
	.brand {
		font-size: 20px;
		font-weight: 600;
	}
	.card h1 {
		font-size: 28px;
		line-height: 1.2;
	}
	.detail {
		font-size: 12px;
		color: var(--muted);
		word-break: break-word;
	}
	@media (max-width: 720px) {
		.app {
			grid-template-columns: minmax(0, 1fr);
		}
		main {
			padding: 20px 16px calc(84px + env(safe-area-inset-bottom));
		}
	}
</style>
