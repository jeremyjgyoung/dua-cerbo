<script lang="ts">
	// Shared: the one screen that lists everything you share, by person.
	// It reads the `shares` table, which stays empty until accounts exist.
	import { resolve } from '$app/paths';
	import Bar from '#lib/bar/Bar.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PersonChip from '#lib/components/PersonChip.svelte';
	import {
		PEOPLE_TABLES,
		PEOPLE_TOP_SQL,
		SHARES_SQL,
		SHARE_TABLES,
		type PersonRow,
		type ShareRow
	} from '#lib/data/people.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { areaById, kindOf } from '#lib/design/kinds.js';

	const shares = liveQuery<ShareRow>(SHARES_SQL, () => [], SHARE_TABLES);
	const people = liveQuery<PersonRow>(PEOPLE_TOP_SQL, () => [50], PEOPLE_TABLES);

	const byPerson = $derived.by(() => {
		const groups: { handle: string; name: string; items: ShareRow[] }[] = [];
		for (const s of shares.rows) {
			let g = groups.find((x) => x.handle === s.handle);
			if (!g) groups.push((g = { handle: s.handle, name: s.name, items: [] }));
			g.items.push(s);
		}
		return groups;
	});
	const itemHref = (s: ShareRow) =>
		s.kind === 'todo'
			? resolve('/tasks') + `?item=${s.item_id}`
			: resolve(areaById(kindOf(s.kind).area).route as '/');
</script>

<svelte:head><title>Shared · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={shares.rows.length
		? `${shares.rows.length} shared · ${byPerson.length} ${byPerson.length === 1 ? 'person' : 'people'}`
		: 'nothing shared · everything is private'}
	title="Shared"
/>

<Bar home="person" />

<div class="cols">
	<div class="col main">
		<Panel area="people" title="shared / everything">
			{#snippet meta()}<span>
					{shares.rows.length}
					{shares.rows.length === 1 ? 'item' : 'items'}
				</span>{/snippet}
			{#if byPerson.length}
				{#each byPerson as g (g.handle)}
					<div class="group">
						<PersonChip handle={g.handle} count={g.items.length} />
						{#each g.items as s (s.id)}
							<a class="row" href={itemHref(s)}>
								<span class="text">{s.title}</span>
								<span class="mono role">{s.role === 'edit' ? 'can edit' : 'can view'}</span>
							</a>
						{/each}
					</div>
				{/each}
			{:else if shares.ready}
				<div class="none">
					<p class="serif big">Nothing is shared.</p>
					<p>
						Everything in Dua Cerbo is private to you. This screen will list every item you share,
						grouped by the person who can see it, with what that person can do.
					</p>
					<p>
						A mention such as <span class="mono">@sam</span> is not a share. It links an item to a person
						in your own list, so you can find it. It gives that person no access.
					</p>
					<p>Sharing needs accounts, which come later.</p>
				</div>
			{/if}
		</Panel>
	</div>

	<div class="col side">
		<Panel area="people" title="people / mentioned">
			{#snippet meta()}<span>{people.rows.length}</span>{/snippet}
			<div class="people">
				{#each people.rows as p (p.id)}
					<PersonChip handle={p.handle} count={p.n} />
				{:else}
					{#if people.ready}
						<p class="quiet">
							Nobody yet. Type <span class="mono">@name</span> when you add something.
						</p>
					{/if}
				{/each}
			</div>
		</Panel>
	</div>
</div>

<style>
	.cols {
		display: flex;
		flex-wrap: wrap;
		gap: var(--gap);
		margin-top: var(--gap);
	}
	.col {
		min-width: 0;
	}
	.main {
		flex: 1.6 1 520px;
	}
	.side {
		flex: 1 1 320px;
	}
	.none {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 16px;
		color: var(--ink-2);
	}
	.big {
		font-size: 22px;
		line-height: 1.3;
		color: var(--ink);
	}
	.group {
		padding: 12px 14px;
		border-top: 1px solid var(--line-3);
	}
	.group:first-child {
		border-top: 0;
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		min-height: 40px;
		color: var(--ink);
		text-decoration: none;
	}
	.role {
		font-size: 12px;
		color: var(--muted);
	}
	.people {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		padding: 14px;
	}
	.quiet {
		color: var(--ink-2);
	}
</style>
