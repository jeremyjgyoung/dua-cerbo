<script lang="ts">
	// Checklists: the lists you use again and again, the one that is selected, and the ones in use now.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import TaskViews from '#lib/components/TaskViews.svelte';
	import {
		CHECKLISTS_SQL,
		CHECKLIST_TABLES,
		GROUPS_SQL,
		THINGS_SQL,
		inGroups,
		lastUseDay,
		oftenLeftOut,
		type ChecklistRow,
		type GroupRow,
		type ThingRow
	} from '#lib/data/checklists.js';
	import { TODO_TABLES, USES_OPEN_SQL, type TodoRow } from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { dateText, toDay } from '#lib/utils/dates.js';

	const today = $derived(clock.today);
	const lists = liveQuery<ChecklistRow>(CHECKLISTS_SQL, () => [], CHECKLIST_TABLES);
	const uses = liveQuery<TodoRow>(USES_OPEN_SQL, () => [], [...TODO_TABLES, 'checklist_steps']);

	// The selected checklist is in the address, so the back button works.
	const picked = $derived(page.url.searchParams.get('list'));
	// With no checklist in the address, the first one shows. With one that is not there
	// (it was deleted), the screen says so: it must not show another list in its place.
	const selected = $derived(picked ? lists.rows.find((l) => l.id === picked) : lists.rows[0]);
	const gone = $derived(!!picked && lists.ready && !selected);
	const selectedId = $derived(selected?.id ?? '');
	const groups = liveQuery<GroupRow>(GROUPS_SQL, () => [selectedId], CHECKLIST_TABLES);
	const things = liveQuery<ThingRow>(THINGS_SQL, () => [selectedId], CHECKLIST_TABLES);
	const shaped = $derived(inGroups(groups.rows, things.rows));
	const doubt = $derived(oftenLeftOut(things.rows));

	const usedAll = $derived(lists.rows.reduce((n, l) => n + l.uses, 0));
	const hrefFor = (id: string) => resolve('/tasks/checklists') + `?list=${id}`;
	const useHref = (id: string) => resolve('/tasks/checklists/use/[id]', { id });
	const times = (n: number) =>
		n === 0 ? 'not used yet' : n === 1 ? 'used once' : `used ${n} times`;
	const lastText = (l: ChecklistRow) => {
		const day = lastUseDay(l, (ms) => toDay(new Date(ms)));
		if (!day) return '';
		// A use that is still to come is the next one, not the last one.
		return day > today ? ` · next ${dateText(day)}` : ` · last ${dateText(day)}`;
	};
	const whenText = (t: TodoRow) =>
		t.due_day
			? dateText(t.due_day).replace(/ \w+$/, '') + (t.due_time ? ` ${t.due_time}` : '')
			: 'no day';

	async function use(id: string, day: string | null) {
		const useId = await actions.useChecklist(id, { day });
		if (useId) await goto(useHref(useId));
	}
	let useDay = $state('');

	async function newList() {
		const id = await actions.addChecklist({ title: 'New checklist' });
		await goto(hrefFor(id));
		document.getElementById('c-name')?.focus();
		(document.getElementById('c-name') as HTMLInputElement | null)?.select();
	}
	async function copy() {
		if (!selected) return;
		const id = await actions.copyChecklist(selectedId, `${selected.title}, a copy`);
		await goto(hrefFor(id));
	}
	async function remove() {
		if (!selected) return;
		if (!confirm(`Delete the checklist "${selected.title}"? The to-dos made from it stay.`)) return;
		await actions.deleteItem(selectedId);
		await goto(resolve('/tasks/checklists'));
	}

	const blurOnEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
	};
	function saveName(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value && value !== selected?.title) void actions.updateItem(selectedId, { title: value });
	}
	function saveThing(t: ThingRow, field: 'name' | 'note', e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value === t[field] || (field === 'name' && !value)) return;
		void actions.updateThing(selectedId, t.id, { [field]: value });
	}
	function saveGroup(id: string, was: string, e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value && value !== was) void actions.renameGroup(selectedId, id, value);
	}

	let drafts = $state<Record<string, string>>({});
	async function addThing(e: SubmitEvent, groupId: string | null) {
		e.preventDefault();
		const key = groupId ?? '';
		const name = (drafts[key] ?? '').trim();
		if (!name) return;
		drafts[key] = '';
		await actions.addThing(selectedId, groupId, name);
	}
	let newGroup = $state('');
	async function addGroup(e: SubmitEvent) {
		e.preventDefault();
		if (await actions.addGroup(selectedId, newGroup)) newGroup = '';
	}
</script>

<PageHeader
	kicker={`${lists.rows.length} checklists · ${uses.rows.length} in use now · used ${usedAll} times`}
	title="Checklists"
>
	<button type="button" class="btn" data-area="tasks" onclick={newList}>
		<svg
			aria-hidden="true"
			width="12"
			height="12"
			viewBox="0 0 12 12"
			fill="none"
			stroke="currentColor"
			stroke-width="1.8"
			stroke-linecap="round"
		>
			<path d="M6 1v10M1 6h10" />
		</svg>
		New checklist
	</button>
	<TaskViews current="checklists" />
</PageHeader>

<Bar home="checklist" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col lists">
		<Panel area="tasks" title="checklists / all">
			{#snippet meta()}<span>{lists.rows.length}</span>{/snippet}
			{#each lists.rows as l (l.id)}
				<div class="list" class:on={l.id === selectedId}>
					<a href={hrefFor(l.id)} aria-current={l.id === selectedId ? 'true' : undefined}>
						<span class="name">{l.title}</span>
						<span class="mono meta">
							{l.things}
							{l.things === 1 ? 'thing' : 'things'} · {times(l.uses)}{lastText(l)}
						</span>
					</a>
					<button
						type="button"
						class="btn small"
						data-area="tasks"
						aria-label={`Use ${l.title} today`}
						disabled={l.things === 0}
						onclick={() => use(l.id, today)}
					>
						Use it
					</button>
				</div>
			{:else}
				{#if lists.ready}
					<p class="empty">
						No checklist yet. Make one for anything you do again and again: packing, a surf day,
						closing the house.
					</p>
				{/if}
			{/each}
		</Panel>

		<Panel area="tasks" title="checklists / in use now">
			{#snippet meta()}<span>{uses.rows.length}</span>{/snippet}
			{#each uses.rows as t (t.id)}
				<a class="use" href={useHref(t.id)}>
					<span class="what">
						<span class="name">
							{t.title}
							{#if t.checklist && t.checklist !== t.title}
								<span class="from">· from {t.checklist}</span>
							{/if}
						</span>
						<span class="mono meta">
							{t.steps_done} of {t.steps}{t.project ? ` · in the project ${t.project}` : ''}
						</span>
					</span>
					<span class="slot mono" class:placed={!!t.due_day}>{whenText(t)}</span>
				</a>
			{:else}
				{#if uses.ready}<p class="empty">No checklist is in use.</p>{/if}
			{/each}
			<p class="foot">
				Using a checklist makes a to-do with the things as its steps. It shows on Tasks on its day,
				like any other to-do.
			</p>
		</Panel>

		<div class="strip dashed">
			Any to-do with steps can be kept as a checklist: on the to-do, choose Save as a checklist.
		</div>
	</div>

	<div class="col one">
		{#if selected}
			<Panel area="tasks" title="checklist / the list itself">
				{#snippet meta()}<span>
						{selected.things}
						{selected.things === 1 ? 'thing' : 'things'}
					</span>{/snippet}
				<div class="head">
					{#key selectedId}
						<label class="sr-only" for="c-name">Name of the checklist</label>
						<input
							id="c-name"
							class="title serif"
							type="text"
							value={selected.title}
							onblur={saveName}
							onkeydown={blurOnEnter}
						/>
					{/key}
					<div class="mono meta">{times(selected.uses)}{lastText(selected)}</div>
					<div class="buttons">
						<button
							type="button"
							class="btn solid"
							data-area="tasks"
							disabled={selected.things === 0}
							onclick={() => use(selectedId, today)}
						>
							Use it today
						</button>
						<span class="on-day">
							<label class="sr-only" for="c-day">A day to use it on</label>
							<input id="c-day" type="date" min={today} bind:value={useDay} />
							<button
								type="button"
								class="btn"
								data-area="tasks"
								disabled={!useDay || selected.things === 0}
								onclick={() => use(selectedId, useDay)}
							>
								Use it on that day
							</button>
						</span>
						<button type="button" class="btn" data-area="tasks" onclick={copy}>Copy it</button>
					</div>
				</div>

				{#each shaped as g (g.id ?? '')}
					<div class="group">
						{#if g.id}
							<div class="group-head">
								<label class="sr-only" for={`g-${g.id}`}>Name of the group</label>
								<input
									id={`g-${g.id}`}
									type="text"
									value={g.name}
									onblur={(e) => saveGroup(g.id!, g.name, e)}
									onkeydown={blurOnEnter}
								/>
								<span class="mono meta">{g.things.length}</span>
								<button
									type="button"
									class="icon"
									aria-label={`Take away the group ${g.name}`}
									onclick={() => actions.removeGroup(selectedId, g.id!)}
								>
									<svg
										aria-hidden="true"
										width="10"
										height="10"
										viewBox="0 0 10 10"
										fill="none"
										stroke="currentColor"
										stroke-width="1.6"
										stroke-linecap="round"
									>
										<path d="M2 2l6 6M8 2l-6 6" />
									</svg>
								</button>
							</div>
						{/if}
						{#each g.things as t, i (t.id)}
							<div class="thing">
								<span class="box" aria-hidden="true"></span>
								<label class="sr-only" for={`t-${t.id}`}>Thing</label>
								<input
									id={`t-${t.id}`}
									class="thing-name"
									type="text"
									value={t.name}
									onblur={(e) => saveThing(t, 'name', e)}
									onkeydown={blurOnEnter}
								/>
								<label class="sr-only" for={`n-${t.id}`}>Note for {t.name}</label>
								<input
									id={`n-${t.id}`}
									class="thing-note mono"
									type="text"
									value={t.note}
									placeholder="note"
									onblur={(e) => saveThing(t, 'note', e)}
									onkeydown={blurOnEnter}
								/>
								{#if t.left_out > 0}
									<span class="mono stat" class:often={t.left_out * 2 > t.offered}>
										left out {t.left_out} of {t.offered}
									</span>
								{/if}
								<button
									type="button"
									class="icon"
									aria-label={`Move ${t.name} earlier`}
									disabled={i === 0}
									onclick={() => actions.moveThing(selectedId, t.id, -1)}
								>
									<svg
										aria-hidden="true"
										width="12"
										height="12"
										viewBox="0 0 12 12"
										fill="none"
										stroke="currentColor"
										stroke-width="1.8"
										stroke-linecap="round"
										stroke-linejoin="round"
									>
										<path d="M2 8l4-4 4 4" />
									</svg>
								</button>
								<button
									type="button"
									class="icon"
									aria-label={`Move ${t.name} later`}
									disabled={i === g.things.length - 1}
									onclick={() => actions.moveThing(selectedId, t.id, 1)}
								>
									<svg
										aria-hidden="true"
										width="12"
										height="12"
										viewBox="0 0 12 12"
										fill="none"
										stroke="currentColor"
										stroke-width="1.8"
										stroke-linecap="round"
										stroke-linejoin="round"
									>
										<path d="M2 4l4 4 4-4" />
									</svg>
								</button>
								<button
									type="button"
									class="icon"
									aria-label={`Take ${t.name} off the checklist`}
									onclick={() => actions.updateThing(selectedId, t.id, { removed: true })}
								>
									<svg
										aria-hidden="true"
										width="10"
										height="10"
										viewBox="0 0 10 10"
										fill="none"
										stroke="currentColor"
										stroke-width="1.6"
										stroke-linecap="round"
									>
										<path d="M2 2l6 6M8 2l-6 6" />
									</svg>
								</button>
							</div>
						{/each}
						<form class="add" onsubmit={(e) => addThing(e, g.id)}>
							<label class="sr-only" for={`a-${g.id ?? 'loose'}`}>
								Add a thing{g.name ? ` to ${g.name}` : ''}
							</label>
							<input
								id={`a-${g.id ?? 'loose'}`}
								type="text"
								placeholder={g.name ? `Add a thing to ${g.name}` : 'Add a thing'}
								autocomplete="off"
								bind:value={drafts[g.id ?? '']}
							/>
						</form>
					</div>
				{/each}

				<form class="add-group" onsubmit={addGroup}>
					<label for="c-group">Add a group</label>
					<input
						id="c-group"
						type="text"
						placeholder="Its name, then Enter"
						autocomplete="off"
						bind:value={newGroup}
					/>
				</form>
				<p class="foot">
					A change here is for the next time you use it. A list already in use stays as it is.
					<button type="button" class="link" onclick={remove}>Delete this checklist</button>
				</p>
			</Panel>

			{#if doubt}
				<div class="strip">
					<span>
						You left out <strong>{doubt.name}</strong>
						{doubt.left_out} of the last {doubt.offered} times. Still want it on the list?
					</span>
					<span class="pair">
						<button
							type="button"
							class="btn small"
							data-area="tasks"
							onclick={() => actions.updateThing(selectedId, doubt.id, { removed: true })}
						>
							Take it off
						</button>
						<button
							type="button"
							class="btn small quiet"
							onclick={() => actions.updateThing(selectedId, doubt.id, { kept: true })}
						>
							Keep it
						</button>
					</span>
				</div>
			{/if}
		{:else if gone}
			<Panel area="tasks" title="checklist / the list itself">
				<p class="empty">
					That checklist is gone: it was deleted. The to-dos that were made from it are still on
					Tasks.
					<a href={resolve('/tasks/checklists')}>See the checklists you have</a>
				</p>
			</Panel>
		{/if}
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
		display: flex;
		flex-direction: column;
		gap: var(--gap);
	}
	.lists {
		flex: 1 1 380px;
	}
	.one {
		flex: 1.3 1 460px;
	}
	.list {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 60px;
		padding: 0 10px 0 0;
		border-top: 1px solid var(--line-3);
	}
	.list:first-of-type {
		border-top: 0;
	}
	.list.on {
		background: var(--tasks-wash);
	}
	.list a {
		flex: 1;
		min-width: 0;
		padding: 8px 14px;
		color: inherit;
		text-decoration: none;
	}
	.name {
		display: block;
		font-weight: 500;
	}
	.on .name {
		font-weight: 600;
	}
	.meta {
		font-size: 12px;
		color: var(--muted);
	}
	.list .meta,
	.use .meta {
		display: block;
	}
	.use {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 60px;
		padding: 4px 14px;
		border-top: 1px solid var(--line-3);
		color: inherit;
		text-decoration: none;
	}
	.use:first-of-type {
		border-top: 0;
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.from {
		font-weight: 400;
		color: var(--muted);
	}
	.slot {
		flex: 0 0 92px;
		padding: 3px 0;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-xs);
		text-align: center;
		font-size: 12px;
		color: var(--muted);
	}
	.slot.placed {
		border: 1px solid transparent;
		background: var(--calendar-tint);
		color: var(--calendar-dark);
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
	.foot {
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
		font-size: 13px;
	}
	.strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 16px;
		padding: 12px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--panel);
		color: var(--ink-2);
	}
	.strip.dashed {
		border-style: dashed;
		border-color: var(--dash);
		background: none;
	}
	.strip strong {
		color: var(--ink);
	}
	.pair {
		display: inline-flex;
		gap: 8px;
	}
	.head {
		padding: 18px 18px 16px;
	}
	.title {
		display: block;
		width: 100%;
		min-height: 44px;
		padding: 0 0 4px;
		border: 0;
		border-bottom: 2px solid var(--tasks);
		border-radius: 0;
		background: transparent;
		font-size: 28px;
		font-weight: 600;
	}
	.head .meta {
		margin-top: 6px;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 14px;
	}
	.on-day {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.on-day input {
		min-height: 40px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.group-head {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 40px;
		padding: 0 8px 0 18px;
		border-top: 1px solid var(--line);
		background: var(--ground);
	}
	.group-head input {
		flex: 1;
		min-width: 0;
		min-height: 32px;
		padding: 0;
		border: 0;
		background: transparent;
		font-size: 13px;
		font-weight: 600;
	}
	.thing {
		display: flex;
		align-items: center;
		gap: 8px;
		min-height: 46px;
		padding: 0 8px 0 18px;
		border-top: 1px solid var(--line-3);
	}
	.box {
		flex: 0 0 16px;
		height: 16px;
		border: 1.5px solid var(--hollow);
		border-radius: 4px;
	}
	.thing input {
		min-width: 0;
		min-height: 36px;
		padding: 0;
		border: 0;
		background: transparent;
	}
	.thing-name {
		flex: 1.2 1 120px;
	}
	.thing-note {
		flex: 1 1 100px;
		font-size: 12px;
		color: var(--ink-2);
	}
	.stat {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.stat.often {
		color: var(--journal-dark);
	}
	.icon {
		flex: 0 0 34px;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 34px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		color: var(--ink);
	}
	.icon:disabled {
		opacity: 0.35;
	}
	.add input {
		display: block;
		width: 100%;
		min-height: 44px;
		padding: 0 14px 0 44px;
		border: 0;
		border-top: 1px solid var(--line-3);
		background: transparent;
	}
	.add-group {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 14px;
		min-height: 46px;
		padding: 0 18px;
		border-top: 1px solid var(--line);
		color: var(--ink-2);
	}
	.add-group input {
		flex: 1 1 180px;
		min-width: 0;
		min-height: 36px;
		border: 0;
		background: transparent;
	}
	.link {
		margin-left: 8px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--ink-2);
		font: inherit;
		text-decoration: underline;
	}
	@media (max-width: 560px) {
		.thing {
			flex-wrap: wrap;
			padding: 6px 8px 6px 14px;
		}
		.thing-note {
			flex-basis: 100%;
			order: 5;
			padding-left: 24px;
		}
	}
</style>
