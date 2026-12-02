<script lang="ts">
	// Shared: the one screen that lists everything that is shared in the space that is open.
	// A share goes one of two ways (you share with a person, or a person shares with you), and
	// the other side can edit or only read. A whole space can be shared too.
	// It reads the `shares` table, which stays empty until accounts exist.
	// With more than one space, it also says how much is shared in each of the others.
	import Bar from '#lib/bar/Bar.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PersonChip from '#lib/components/PersonChip.svelte';
	import ShareIcon from '#lib/components/ShareIcon.svelte';
	import SpaceMark from '#lib/components/SpaceMark.svelte';
	import {
		PEOPLE_TABLES,
		PEOPLE_TOP_SQL,
		SHARES_SQL,
		SHARE_TABLES,
		roleText,
		type PersonRow,
		type ShareRow
	} from '#lib/data/people.js';
	import { spaceAccess, spaceShareText } from '#lib/data/spaces.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { itemHref } from '#lib/design/links.js';
	import { liveSpaces } from '#lib/spaces/live.svelte.js';
	import { spaceSwitch } from '#lib/spaces/switch.svelte.js';
	import { count } from '#lib/utils/words.js';

	const shares = liveQuery<ShareRow>(SHARES_SQL, () => [], SHARE_TABLES);
	const people = liveQuery<PersonRow>(PEOPLE_TOP_SQL, () => [50], PEOPLE_TABLES);
	const spaces = liveSpaces();
	const open = $derived(spaces.open);
	const others = $derived(spaces.others);
	/** " in Work", when there is more than one space to tell apart. */
	const inSpace = $derived(open && others.length ? ` in ${open.name}` : '');
	/** Set when the whole space is shared: then everything in it is, whatever is listed below. */
	const whole = $derived(open && spaceAccess(open).length ? spaceShareText(open) : '');

	type Group = { handle: string; name: string; items: ShareRow[] };
	function byPerson(rows: ShareRow[]): Group[] {
		const groups: Group[] = [];
		for (const s of rows) {
			let g = groups.find((x) => x.handle === s.handle);
			if (!g) groups.push((g = { handle: s.handle, name: s.name, items: [] }));
			g.items.push(s);
		}
		return groups;
	}
	const mine = $derived(shares.rows.filter((s) => s.from_me));
	const theirs = $derived(shares.rows.filter((s) => !s.from_me));
	const lists = $derived(
		[
			{ id: 'by you', rows: mine, groups: byPerson(mine) },
			{ id: 'with you', rows: theirs, groups: byPerson(theirs) }
		].filter((l) => l.rows.length)
	);
	const kicker = $derived.by(() => {
		const parts = [
			whole ? 'the whole space is shared' : '',
			mine.length ? `${mine.length} shared by you` : '',
			theirs.length ? `${theirs.length} shared with you` : ''
		].filter(Boolean);
		return parts.length ? parts.join(' · ') : `nothing shared${inSpace} · everything is private`;
	});
	const shareHref = (s: ShareRow) => itemHref({ kind: s.kind, id: s.item_id });
</script>

<svelte:head><title>Shared · Dua Cerbo</title></svelte:head>

<PageHeader {kicker} title="Shared" />

<Bar home="person" />

<div class="cols">
	<div class="col main">
		{#if whole}
			<p class="whole">
				<ShareIcon shared size={16} />
				<span>
					<strong>{open?.name}, the whole space.</strong>
					{whole}. That covers everything in it.
				</span>
			</p>
		{/if}
		{#each lists as l (l.id)}
			<Panel area="people" title={`shared / ${l.id}`}>
				{#snippet meta()}<span>{count(l.rows.length, 'item')}</span>{/snippet}
				{#each l.groups as g (g.handle)}
					<div class="group">
						<PersonChip handle={g.handle} count={g.items.length} />
						{#each g.items as s (s.id)}
							<a class="row" href={shareHref(s)}>
								<span class="text">{s.title}</span>
								<span class="mono role">{roleText(s)}</span>
							</a>
						{/each}
					</div>
				{/each}
			</Panel>
		{:else}
			{#if shares.ready && !whole}
				<Panel area="people" title="shared / everything">
					{#snippet meta()}<span>0 items</span>{/snippet}
					<div class="none">
						<p class="serif big">Nothing is shared{inSpace}.</p>
						<p>
							Everything in Dua Cerbo is private to you. This screen will list what is shared{inSpace
								? ' in this space'
								: ''}, by person, in two lists:
						</p>
						<ul>
							<li>
								<strong>Shared by you.</strong> It is yours. The other person can edit it with you, or
								can only read it.
							</li>
							<li>
								<strong>Shared with you.</strong> It is another person's. You can edit it, or only read
								it.
							</li>
						</ul>
						<p>
							A share is of one item, of an item with what is in it (a project with its steps), or
							of a whole space.
						</p>
						<p>
							A mention such as <span class="mono">@sam</span> is not a share. It links an item to a person
							in your own list, so you can find it. It gives that person no access.
						</p>
						<p>Sharing needs accounts, which come later.</p>
					</div>
				</Panel>
			{/if}
		{/each}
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

		{#if others.length}
			<Panel area="people" title="shared / in your other spaces">
				{#snippet meta()}<span>{others.length}</span>{/snippet}
				<ul class="spaces">
					{#each others as s (s.id)}
						<li>
							<SpaceMark name={s.name} hollow />
							<span class="text">
								<span class="name">{s.name}</span>
								<span class="who">{spaceShareText(s)}</span>
							</span>
							<button
								type="button"
								class="btn small quiet"
								aria-label={`Open ${s.name}`}
								onclick={() => spaceSwitch.to(s.id)}
							>
								Open
							</button>
						</li>
					{/each}
				</ul>
			</Panel>
		{/if}
	</div>
</div>

<style>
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
	.none ul {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin: 0;
		padding-left: 18px;
	}
	.none strong {
		color: var(--ink);
	}
	.whole {
		display: flex;
		align-items: flex-start;
		gap: 10px;
		padding: 12px 14px;
		border: 1px solid var(--ink);
		border-radius: var(--radius-s);
		background: var(--panel);
		color: var(--ink-2);
	}
	.whole :global(svg) {
		flex: none;
		margin-top: 3px;
		color: var(--ink);
	}
	.whole strong {
		color: var(--ink);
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
	.spaces {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.spaces li {
		display: flex;
		align-items: center;
		gap: 10px;
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
	}
	.spaces li:first-child {
		border-top: 0;
	}
	.text {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.name {
		font-weight: 600;
	}
	.who {
		color: var(--ink-2);
	}
</style>
