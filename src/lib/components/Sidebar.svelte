<script lang="ts">
	// The sidebar: the areas, the most used tags, and the state of the stored data.
	// On a narrow screen it becomes a bar at the bottom.
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { AREAS, AREA_VIEWS, type AreaId } from '#lib/design/kinds.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import {
		NAV_COUNTS_SQL,
		TASK_VIEW_COUNTS_SQL,
		TASK_VIEW_TABLES,
		type NavCounts
	} from '#lib/data/overview.js';
	import {
		PEOPLE_TABLES,
		PEOPLE_TOP_SQL,
		SHARE_COUNT_SQL,
		SHARE_TABLES,
		initial,
		type PersonRow
	} from '#lib/data/people.js';
	import { TAGS_FIND_SQL, TAG_TOTAL_SQL, type TagHit } from '#lib/data/search.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { clockTime } from '#lib/utils/dates.js';
	import { onMount } from 'svelte';
	import SpaceSwitch from './SpaceSwitch.svelte';

	let {
		persistent,
		sample,
		onclear
	}: {
		persistent: boolean;
		/** True while the sample data is loaded. */
		sample: boolean;
		onclear: () => void;
	} = $props();

	/** True once the browser holds a copy of the app's files, so the app opens with no connection. */
	let offline = $state(false);
	onMount(() => {
		let gone = false;
		const sw = 'serviceWorker' in navigator ? navigator.serviceWorker : null;
		// `ready` waits for a worker that has finished copying. The copy is asked for itself:
		// in development there is a worker too, and it keeps nothing.
		void sw?.getRegistration().then(async (reg) => {
			if (!reg) return;
			await sw.ready;
			const copies = await caches.keys();
			if (!gone) offline = copies.some((name) => name.startsWith('dua-cerbo-'));
		});
		return () => (gone = true);
	});

	const counts = liveQuery<NavCounts>(NAV_COUNTS_SQL, () => [], ['items', 'todos']);
	const subCounts = liveQuery<Record<string, number>>(
		TASK_VIEW_COUNTS_SQL,
		() => [],
		TASK_VIEW_TABLES
	);
	const topTags = liveQuery<TagHit>(TAGS_FIND_SQL, () => ['%', 5], ['tags', 'item_tags', 'items']);
	// A tag counts when an item of this space has it, so the count follows the items too.
	const tagTotal = liveQuery<{ n: number }>(TAG_TOTAL_SQL, () => [], [
		'tags',
		'item_tags',
		'items'
	]);
	const people = liveQuery<PersonRow>(PEOPLE_TOP_SQL, () => [5], PEOPLE_TABLES);
	const shareCount = liveQuery<{ n: number }>(SHARE_COUNT_SQL, () => [], SHARE_TABLES);
	const lastSave = liveQuery<{ at: number | null }>(
		'SELECT MAX(at) AS at FROM change_log',
		() => [],
		['change_log']
	);

	const path = $derived(page.url.pathname);
	const under = (route: string) => path === route || path.startsWith(route + '/');
	/** The screens listed under an area. */
	const subViewsOf = (id: AreaId) => (AREA_VIEWS[id] ?? []).filter((v) => v.inSidebar);
	const subView = $derived(
		Object.values(AREA_VIEWS)
			.flat()
			.find((v) => v.inSidebar && under(v.route))
	);
	/** True while one of the screens listed under the area is open. */
	const holdsOpen = (id: AreaId) => subViewsOf(id).some((v) => v.id === subView?.id);
	/** An area is the current one unless one of the screens listed under it is. */
	const current = (id: AreaId, route: string) =>
		route === '/' ? path === '/' : under(route) && !holdsOpen(id);
	/** How many things a screen under an area holds, when it has a number to show. */
	const subCount = (id: string): number | null => subCounts.rows[0]?.[id] ?? null;
	const countFor = (id: AreaId): number | null => {
		const c = counts.rows[0];
		if (!c) return null;
		if (id === 'inbox') return c.inbox;
		if (id === 'tasks') return c.tasks;
		if (id === 'notes') return c.notes;
		if (id === 'saved') return c.saved;
		return null;
	};
	const lensTag = $derived(page.url.searchParams.get('tag'));
	const savedAt = $derived.by(() => {
		const at = lastSave.rows[0]?.at;
		// Reading the clock keeps "today" correct after midnight.
		void clock.today;
		return at ? clockTime(at) : null;
	});
</script>

<aside>
	<a class="brand serif" href={resolve('/')}>
		<svg
			aria-hidden="true"
			width="18"
			height="18"
			viewBox="0 0 16 16"
			fill="none"
			stroke="var(--tasks)"
			stroke-width="1.6"
			stroke-linecap="round"
			stroke-linejoin="round"
		>
			<path d="M3 13c0-6 4-10 10-10 0 6-4 10-10 10zM3 13l5-5" />
		</svg>
		Dua Cerbo
	</a>

	<div class="space"><SpaceSwitch /></div>

	<nav aria-label="Areas" class="areas">
		{#each AREAS.filter((a) => a.inNav) as a (a.id)}
			{@const n = countFor(a.id)}
			<a
				href={resolve(a.route as '/')}
				data-area={a.id}
				aria-current={current(a.id, a.route) ? 'page' : undefined}
				class:open={holdsOpen(a.id)}
			>
				<span class="square" class:hollow={a.id === 'inbox'} aria-hidden="true"></span>
				<span class="label">{a.label}</span>
				{#if n !== null}<span class="count mono">{n}</span>{/if}
			</a>
			{#each subViewsOf(a.id) as v (v.id)}
				{@const sn = subCount(v.id)}
				<a
					class="sub"
					href={resolve(v.route as '/')}
					data-area={a.id}
					aria-current={subView?.id === v.id ? 'page' : undefined}
				>
					<span class="label">{v.label}</span>
					{#if sn !== null}<span class="count mono">{sn}</span>{/if}
				</a>
			{/each}
		{/each}
	</nav>

	<nav aria-label="Top tags" class="tags mono">
		<div class="heading">TOP TAGS</div>
		{#each topTags.rows as t (t.name)}
			<a
				href={resolve('/') + `?tag=${encodeURIComponent(t.name)}`}
				aria-current={path === '/' && lensTag === t.name ? 'true' : undefined}
			>
				<span><span class="hash">#</span>{t.name}</span>
				<span class="count">{t.n}</span>
			</a>
		{/each}
		{#if tagTotal.rows[0]}
			<a class="hint" href={resolve('/tags')} aria-current={path === '/tags' ? 'true' : undefined}>
				all {tagTotal.rows[0].n} tags
			</a>
		{/if}
	</nav>

	<nav aria-label="People" class="people">
		<div class="heading mono">PEOPLE</div>
		{#each people.rows as p (p.id)}
			<a
				href={resolve('/people/[handle]', { handle: p.handle })}
				aria-current={path === `/people/${p.handle}` ? 'page' : undefined}
			>
				<span class="mark" aria-hidden="true">{initial(p.name)}</span>
				<span class="label">{p.name}</span>
				<span class="count mono">{p.n}</span>
			</a>
		{/each}
		<a href={resolve('/shared')} aria-current={path === '/shared' ? 'page' : undefined}>
			<svg
				aria-hidden="true"
				width="20"
				height="16"
				viewBox="0 0 16 16"
				fill="none"
				stroke="currentColor"
				stroke-width="1.4"
			>
				<circle cx="6" cy="8" r="3.5" /><circle cx="10.5" cy="8" r="3.5" />
			</svg>
			<span class="label">Shared</span>
			<span class="count mono">{shareCount.rows[0]?.n ?? 0}</span>
		</a>
	</nav>

	<div class="foot mono">
		{#if persistent}
			{#if savedAt}saved on this device {savedAt}{:else}saved on this device{/if}<br />
			not backed up yet
			{#if offline}<br />opens with no connection{/if}
		{:else}
			<strong>not saved</strong><br />
			this browser gave no storage
		{/if}
		<br /><a class="link" href={resolve('/export')}>export your data</a>
		{#if sample}
			<br /><button type="button" class="link" onclick={onclear}>clear sample data</button>
		{/if}
	</div>
</aside>

<style>
	aside {
		display: flex;
		flex-direction: column;
		gap: 22px;
		padding: 24px 14px 18px;
		background: var(--side);
		border-right: 1px solid var(--line-2);
	}
	.brand {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 0 10px;
		color: var(--ink);
		font-size: 20px;
		font-weight: 600;
		text-decoration: none;
	}
	.space {
		/* It belongs to the app's name above it, so it sits closer to it than the lists below do. */
		margin-top: -8px;
	}
	nav {
		display: flex;
		flex-direction: column;
		gap: 2px;
	}
	.areas a {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 40px;
		padding: 0 10px;
		border-radius: var(--radius-s);
		color: var(--ink-2);
		text-decoration: none;
	}
	.areas a[aria-current='page'] {
		background: var(--panel);
		color: var(--ink);
		font-weight: 600;
	}
	.areas a:hover {
		color: var(--ink);
	}
	/* An area stays bold while one of the screens under it is open. */
	.areas a.open {
		color: var(--ink);
		font-weight: 600;
	}
	.areas a.sub {
		min-height: 36px;
		padding-left: 30px;
		font-size: 13px;
	}
	.square {
		width: 10px;
		height: 10px;
		border: 2px solid var(--a);
		border-radius: 3px;
		background: var(--a);
	}
	.square.hollow {
		background: transparent;
	}
	.count {
		margin-left: auto;
		font-size: 12px;
		font-weight: 400;
		color: var(--muted);
	}
	.tags {
		font-size: 13px;
	}
	.heading {
		padding: 0 10px 6px;
		font-size: 11px;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.tags a {
		display: flex;
		justify-content: space-between;
		align-items: center;
		min-height: 34px;
		padding: 0 10px;
		border-radius: var(--radius-s);
		color: var(--ink);
		text-decoration: none;
	}
	.tags a[aria-current='true'] {
		background: var(--tags-tint);
		color: var(--tags-dark);
		font-weight: 500;
	}
	.tags a[aria-current='true'] .count,
	.tags a[aria-current='true'] .hash {
		color: inherit;
	}
	.hash {
		color: var(--tags);
	}
	.tags a.hint {
		min-height: 32px;
		font-size: 12px;
		color: var(--tags-mid);
		text-decoration: underline;
	}
	.people a {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 36px;
		padding: 0 10px;
		border-radius: var(--radius-s);
		color: var(--ink-2);
		text-decoration: none;
	}
	.people a:hover {
		color: var(--ink);
	}
	.people a[aria-current='page'] {
		background: var(--panel);
		color: var(--ink);
		font-weight: 600;
	}
	.mark {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 20px;
		height: 20px;
		border: 1.5px solid var(--ink);
		border-radius: 50%;
		color: var(--ink);
		font-size: 11px;
		font-weight: 600;
	}
	a[aria-current='page'] .mark {
		background: var(--ink);
		color: #fff;
	}
	.foot {
		margin-top: auto;
		padding: 0 10px;
		font-size: 12px;
		color: var(--muted);
	}
	.link {
		padding: 6px 0;
		border: 0;
		background: none;
		color: var(--ink-2);
		font: inherit;
		text-decoration: underline;
	}

	/* Narrow screens: a bar at the bottom with the areas only. */
	@media (max-width: 720px) {
		aside {
			position: fixed;
			z-index: 10;
			left: 0;
			right: 0;
			bottom: 0;
			flex-direction: row;
			gap: 0;
			padding: 4px 4px calc(4px + env(safe-area-inset-bottom));
			border-right: 0;
			border-top: 1px solid var(--line-2);
		}
		.brand,
		.space,
		.tags,
		.people,
		.foot,
		.areas a.sub {
			display: none;
		}
		.areas {
			flex: 1;
			flex-direction: row;
			gap: 0;
		}
		.areas a {
			flex: 1;
			flex-direction: column;
			justify-content: center;
			gap: 4px;
			min-height: 48px;
			padding: 4px 0;
			font-size: 11px;
		}
		.areas .count {
			display: none;
		}
	}
	/* Eight areas side by side on a phone: the names need to be a little smaller to fit. */
	@media (max-width: 440px) {
		.areas a {
			font-size: 10px;
		}
	}
</style>
