<script lang="ts">
	// Spaces: every space you keep, what each one holds and who can see it.
	// A space is opened, added, renamed and deleted here. The sidebar opens one too.
	import { tick } from 'svelte';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import ShareIcon from '#lib/components/ShareIcon.svelte';
	import SpaceMark from '#lib/components/SpaceMark.svelte';
	import {
		NAME_MAX,
		DELETED_SPACES_SQL,
		addSpace,
		cleanSpaceName,
		deleteSpace,
		renameSpace,
		restoreSpace,
		spaceIsShared,
		spaceShareText,
		spaceText,
		type DeletedSpaceRow,
		type SpaceRow
	} from '#lib/data/spaces.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { dateText, toDay } from '#lib/utils/dates.js';
	import { db, device } from '#lib/db/index.js';
	import { liveSpaces } from '#lib/spaces/live.svelte.js';
	import { spaceSwitch } from '#lib/spaces/switch.svelte.js';
	import { count } from '#lib/utils/words.js';

	const spaces = liveSpaces();
	const open = $derived(spaces.open);
	const deleted = liveQuery<DeletedSpaceRow>(DELETED_SPACES_SQL, () => [], ['spaces', 'items']);
	/** What the last restore did, in words. */
	let restored = $state('');

	let newName = $state('');
	let newInput = $state<HTMLInputElement>();
	let renaming = $state<string | null>(null);
	let renameText = $state('');
	/** What to say when something could not be done, and about which space ('' for the new one). */
	let problem = $state<{ id: string; text: string } | null>(null);

	const TAKEN = 'Another space has that name.';

	// "New space" in the sidebar comes here with ?new, and the name can be typed at once.
	// A screen is hidden for a moment while its data arrives, and a hidden field cannot take
	// the cursor, so it is tried on each frame until the field has it.
	$effect(() => {
		const el = newInput;
		if (!el || !page.url.searchParams.has('new')) return;
		let tries = 40;
		let frame = requestAnimationFrame(function take() {
			el.focus();
			if (document.activeElement !== el && --tries > 0) frame = requestAnimationFrame(take);
		});
		return () => cancelAnimationFrame(frame);
	});

	async function add(e: SubmitEvent) {
		e.preventDefault();
		problem = null;
		if (!cleanSpaceName(newName)) return;
		const id = await addSpace(db(), device(), newName);
		if (!id) {
			problem = { id: '', text: TAKEN };
			return;
		}
		newName = '';
		// A new space is opened at once, on Today: that is where it is filled.
		await spaceSwitch.to(id, resolve('/'));
	}

	async function startRename(s: SpaceRow) {
		problem = null;
		renaming = s.id;
		renameText = s.name;
		await tick();
		const el = document.getElementById(`rename-${s.id}`) as HTMLInputElement | null;
		el?.focus();
		el?.select();
	}

	async function saveRename(e: SubmitEvent, s: SpaceRow) {
		e.preventDefault();
		if (!cleanSpaceName(renameText)) return;
		if (await renameSpace(db(), device(), s.id, renameText)) {
			renaming = null;
			problem = null;
		} else problem = { id: s.id, text: TAKEN };
	}

	async function remove(s: SpaceRow) {
		problem = null;
		const what =
			s.items === 0
				? 'It is empty.'
				: `Everything in it goes with it: ${count(s.items, 'item')}, of every kind.`;
		if (!confirm(`Delete the space "${s.name}"? ${what} It can be restored from this screen.`))
			return;
		restored = '';
		const result = await deleteSpace(db(), device(), s.id);
		if (result === 'timer')
			problem = { id: s.id, text: `The timer is on a to-do of ${s.name}. Stop the timer first.` };
	}

	async function restore(s: DeletedSpaceRow) {
		problem = null;
		const name = await restoreSpace(db(), device(), s.id);
		if (!name) return;
		restored =
			name === s.name
				? `${name} is back, with ${s.items === 0 ? 'nothing in it' : count(s.items, 'item')}.`
				: `It is back as "${name}", because another space is called ${s.name}.`;
	}
</script>

<svelte:head><title>Spaces · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={`${count(spaces.rows.length, 'space')}${open ? ` · ${open.name} is open` : ''}`}
	title="Spaces"
/>

<div class="cols" data-area="today">
	<div class="col main">
		<Panel area="today" title="spaces / all">
			{#snippet meta()}<span>{spaces.rows.length}</span>{/snippet}
			<ul>
				{#each spaces.rows as s (s.id)}
					<li class:open={!!s.open}>
						<SpaceMark name={s.name} hollow={!s.open} large />
						<div class="text">
							{#if renaming === s.id}
								<form class="rename" onsubmit={(e) => saveRename(e, s)}>
									<label class="sr-only" for={`rename-${s.id}`}>New name for {s.name}</label>
									<input
										id={`rename-${s.id}`}
										bind:value={renameText}
										maxlength={NAME_MAX}
										autocomplete="off"
										onkeydown={(e) => {
											if (e.key === 'Escape') renaming = null;
										}}
									/>
									<button type="submit" class="btn small solid">Save</button>
									<button type="button" class="btn small quiet" onclick={() => (renaming = null)}>
										Cancel
									</button>
								</form>
							{:else}
								<h3 class="serif">
									{s.name}
									{#if s.open}<span class="here mono">OPEN</span>{/if}
								</h3>
							{/if}
							<p class="what mono">{spaceText(s)}</p>
							<p class="who" class:shared={spaceIsShared(s)}>
								<ShareIcon shared={spaceIsShared(s)} />
								{spaceShareText(s)}
							</p>
							{#if problem?.id === s.id}<p class="problem" role="alert">{problem.text}</p>{/if}
						</div>
						<div class="acts">
							{#if !s.open}
								<button
									type="button"
									class="btn small solid"
									aria-label={`Open ${s.name}`}
									onclick={() => spaceSwitch.to(s.id, resolve('/'))}
								>
									Open
								</button>
							{/if}
							{#if renaming !== s.id}
								<button
									type="button"
									class="btn small quiet"
									aria-label={`Rename ${s.name}`}
									onclick={() => startRename(s)}
								>
									Rename
								</button>
							{/if}
							<button
								type="button"
								class="btn small quiet"
								aria-label={`Delete ${s.name}`}
								disabled={spaces.rows.length === 1}
								title={spaces.rows.length === 1 ? 'There is always one space' : undefined}
								onclick={() => remove(s)}
							>
								Delete
							</button>
						</div>
					</li>
				{/each}
			</ul>
		</Panel>

		{#if deleted.rows.length || restored}
			<Panel area="today" title="spaces / deleted">
				{#snippet meta()}<span>{deleted.rows.length}</span>{/snippet}
				{#if restored}<p class="restored" role="status">{restored}</p>{/if}
				<ul>
					{#each deleted.rows as s (s.id)}
						<li class="gone">
							<SpaceMark name={s.name} hollow large />
							<div class="text">
								<h3 class="serif">{s.name}</h3>
								<p class="what mono">
									{s.items === 0 ? 'empty' : count(s.items, 'item')} · deleted {dateText(
										toDay(new Date(s.deleted_at))
									)}
								</p>
							</div>
							<div class="acts">
								<button
									type="button"
									class="btn small solid"
									aria-label={`Restore ${s.name}`}
									onclick={() => restore(s)}
								>
									Restore
								</button>
							</div>
						</li>
					{/each}
				</ul>
			</Panel>
		{/if}
	</div>

	<div class="col side">
		<Panel area="today" title="spaces / new">
			<form class="new" onsubmit={add}>
				<label for="space-name">Name</label>
				<div class="line">
					<input
						id="space-name"
						bind:this={newInput}
						bind:value={newName}
						maxlength={NAME_MAX}
						autocomplete="off"
						placeholder="Such as Work"
					/>
					<button type="submit" class="btn solid" disabled={!cleanSpaceName(newName)}>
						Add and open
					</button>
				</div>
				{#if problem?.id === ''}<p class="problem" role="alert">{problem.text}</p>{/if}
			</form>
		</Panel>

		<Panel area="today" title="spaces / how they work">
			<div class="about">
				<p>
					A space keeps its own to-dos and habits, projects, checklists, grocery list, calendar,
					journal, notes, saved items, inbox and tags. What you add goes into the space that is
					open, and the bar searches that space.
				</p>
				<p>
					People are the same in every space. Each space lists the mentions and the shared items
					that are in it, on its <a href={resolve('/shared')}>Shared</a> screen: what you share, what
					is shared with you, and who can edit or only read.
				</p>
				<p>The timer is one for all spaces: it goes on when you open another space.</p>
				<p>
					An item moves to another space with "Move to…", beside the label that says who can see it.
					What is under it goes with it. In the bar, <span class="mono">/space work</span>
					opens a space and <span class="mono">/space new garden</span> makes one. A deleted space is
					kept, and can be restored here.
				</p>
			</div>
		</Panel>
	</div>
</div>

<style>
	.main {
		flex: 1.6 1 520px;
	}
	.side {
		flex: 1 1 320px;
	}
	ul {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		gap: 10px 14px;
		padding: 14px 16px;
		border-top: 1px solid var(--line-3);
	}
	li:first-child {
		border-top: 0;
	}
	.text {
		flex: 1 1 220px;
		display: flex;
		flex-direction: column;
		gap: 4px;
		min-width: 0;
	}
	h3 {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 20px;
		line-height: 1.25;
		font-weight: 600;
	}
	.here {
		padding: 2px 6px;
		border-radius: 4px;
		background: var(--neutral-tint);
		font-size: 10px;
		font-weight: 400;
		letter-spacing: 0.08em;
		color: var(--ink-2);
	}
	.what {
		font-size: 12px;
		color: var(--muted);
	}
	.who {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		color: var(--ink-2);
	}
	.who.shared {
		color: var(--ink);
		font-weight: 500;
	}
	.acts {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	.gone h3 {
		color: var(--ink-2);
	}
	.restored {
		padding: 12px 16px 0;
		color: var(--ink-2);
	}
	.rename {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}
	input {
		flex: 1 1 140px;
		min-width: 0;
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.rename input {
		min-height: 32px;
	}
	.new {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 14px 16px 16px;
	}
	.new label {
		font-family: var(--mono);
		font-size: 11px;
		letter-spacing: 0.08em;
		color: var(--muted);
		text-transform: uppercase;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
	}
	.problem {
		color: var(--journal-dark);
	}
	.about {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px 16px;
		color: var(--ink-2);
	}
</style>
