<script lang="ts">
	// A checklist in use: tick the things, leave one out, add one for this time,
	// and say whether each change should go back to the checklist.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Check from '#lib/components/Check.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import TaskViews from '#lib/components/TaskViews.svelte';
	import {
		RUN_SQL,
		RUN_TABLES,
		runChanges,
		runGroups,
		type RunChange,
		type RunStep
	} from '#lib/data/checklists.js';
	import { splitWords } from '#lib/data/refs.js';
	import { ONE_SQL, TODO_TABLES, type TodoRow } from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { longDay } from '#lib/utils/dates.js';

	const id = $derived(page.params.id ?? '');
	const found = liveQuery<TodoRow>(ONE_SQL, () => [id], TODO_TABLES);
	const todo = $derived(found.rows[0]);
	const steps = liveQuery<RunStep>(RUN_SQL, () => [id], RUN_TABLES);

	const groups = $derived(runGroups(steps.rows));
	const live = $derived(steps.rows.filter((s) => s.deleted_at === null));
	const doneCount = $derived(live.filter((s) => s.done_at !== null).length);
	const left = $derived(live.length - doneCount);
	const changes = $derived(runChanges(steps.rows));
	const percent = $derived(live.length ? Math.round((doneCount / live.length) * 100) : 0);
	const whenLine = $derived(
		todo?.due_day
			? `${longDay(todo.due_day)}${todo.due_time ? `, at ${todo.due_time}` : ''}`
			: 'No day yet'
	);
	const short = $derived((todo?.title ?? '').toLowerCase());
	const groupCount = (things: RunStep[]) => {
		const inUse = things.filter((s) => s.deleted_at === null);
		return `${inUse.filter((s) => s.done_at !== null).length} of ${inUse.length}`;
	};

	let draft = $state('');
	// The group a new thing goes into: the one that was picked, or else the first.
	let pickedGroup = $state<string | null>(null);
	const draftGroup = $derived(
		pickedGroup !== null && groups.some((g) => g.name === pickedGroup)
			? pickedGroup
			: (groups[0]?.name ?? '')
	);
	async function add(e: SubmitEvent) {
		e.preventDefault();
		if (await actions.addForThisTime(id, draft, draftGroup)) draft = '';
	}
	async function tickAll() {
		await actions.setDone(id, true);
	}
	async function stop() {
		if (!confirm(`Stop using "${todo.title}" this time? The checklist itself stays.`)) return;
		await actions.deleteItem(id);
		await goto(resolve('/tasks/checklists'));
	}
	const yesLabel = (c: RunChange) =>
		c.kind === 'added' ? 'Add to the checklist' : 'Take off the checklist';
	const result = (c: RunChange) =>
		c.step.decision === 'list'
			? c.kind === 'added'
				? 'On the checklist from now on.'
				: 'Off the checklist from now on.'
			: 'Only this time. The checklist stays as it was.';
	// `checklist` is the name of the checklist, and null once the checklist was deleted.
	const listHref = $derived(
		resolve('/tasks/checklists') + (todo?.checklist ? `?list=${todo.checklist_id}` : '')
	);
</script>

{#if todo}
	<PageHeader
		kicker={`checklists / in use · ${doneCount} of ${live.length} done`}
		title={todo.title}
	>
		<button type="button" class="btn" data-area="tasks" disabled={left === 0} onclick={tickAll}>
			Tick everything
		</button>
		<TaskViews current="checklists" />
	</PageHeader>
	<p class="when">{whenLine}</p>

	<div class="track" role="img" aria-label={`${doneCount} of ${live.length} done`}>
		<span style:width={`${percent}%`}></span>
	</div>

	<div class="cols" data-sveltekit-reset="false">
		<div class="col main">
			<Panel area="tasks" title={`${short} / this time`}>
				{#snippet meta()}<span>{left === 0 ? 'all done' : `${left} to go`}</span>{/snippet}
				{#each groups as g (g.name)}
					{#if g.name}
						<div class="group-head">
							<h3>{g.name}</h3>
							<span class="mono count">{groupCount(g.things)}</span>
						</div>
					{/if}
					{#each g.things as s (s.id)}
						{@const out = s.deleted_at !== null}
						<div class="row" class:out class:done={!out && s.done_at !== null}>
							{#if out}
								<span class="nobox" aria-hidden="true"></span>
							{:else}
								<Check
									checked={s.done_at !== null}
									label={`Done: ${s.title}`}
									onchange={(c: boolean) => void actions.setDone(s.id, c)}
								/>
							{/if}
							<span class="name">{s.title}</span>
							{#if out}
								<span class="chip mono">left out this time</span>
							{:else if s.thing_id === null}
								<span class="chip mono added">added this time</span>
							{/if}
							<button
								type="button"
								class="quiet-btn"
								aria-label={`${out ? 'Put back' : 'Leave out'} ${s.title}`}
								onclick={() => (out ? actions.putBack(s.id) : actions.leaveOut(s.id))}
							>
								{out ? 'Put back' : 'Leave out'}
							</button>
						</div>
					{/each}
				{/each}
				<form class="add" onsubmit={add}>
					<label class="sr-only" for="u-add">Add a thing for this time</label>
					<input
						id="u-add"
						type="text"
						placeholder="Add a thing for this time, then Enter"
						autocomplete="off"
						bind:value={draft}
					/>
					{#if groups.filter((g) => g.name).length > 1}
						<label class="sr-only" for="u-group">Its group</label>
						<select
							id="u-group"
							value={draftGroup}
							onchange={(e) => (pickedGroup = e.currentTarget.value)}
						>
							{#each groups as g (g.name)}
								<option value={g.name}>{g.name || 'No group'}</option>
							{/each}
						</select>
					{/if}
				</form>
			</Panel>

			<div class="strip dashed">
				When every thing is ticked, the to-do is done and this use goes into the checklist's
				history.
			</div>
		</div>

		<div class="col side">
			<Panel area="tasks" title="this time / what you changed">
				{#snippet meta()}<span>{changes.length || 'nothing'}</span>{/snippet}
				{#each changes as c (c.step.id)}
					<div class="change">
						<div class="what">
							<span class="sign mono" class:minus={c.kind === 'left'} aria-hidden="true">
								{c.kind === 'added' ? '+' : '−'}
							</span>
							<span>
								<strong>{c.step.title}</strong>
								<span class="muted">
									· {c.kind === 'added' ? 'added this time' : 'left out this time'}
								</span>
							</span>
						</div>
						{#if !todo.checklist}
							<div class="decided">
								<span>The checklist is gone, so this is for this time only.</span>
							</div>
						{:else if c.step.decision}
							<div class="decided">
								<span>{result(c)}</span>
								<button
									type="button"
									class="link"
									aria-label={`Undo the choice for ${c.step.title}`}
									onclick={() => actions.decide(c.step.id, null)}
								>
									Undo
								</button>
							</div>
						{:else}
							<div class="ask">
								<button
									type="button"
									class="btn small"
									data-area="tasks"
									aria-label={`${yesLabel(c)}: ${c.step.title}`}
									onclick={() => actions.decide(c.step.id, 'list')}
								>
									{yesLabel(c)}
								</button>
								<button
									type="button"
									class="btn small quiet"
									aria-label={`Only this time: ${c.step.title}`}
									onclick={() => actions.decide(c.step.id, 'once')}
								>
									Only this time
								</button>
							</div>
						{/if}
					</div>
				{:else}
					{#if steps.ready}
						<p class="empty">Nothing. This time is the same as the checklist.</p>
					{/if}
				{/each}
				<p class="foot">
					The checklist itself changes only when you say so here, or when you edit it.
				</p>
			</Panel>

			<Panel area="tasks" title="this time / about">
				<div class="about">
					<div class="field">
						<span class="k mono">FROM</span>
						{#if todo.checklist}
							<a href={listHref}>{todo.checklist}</a>
						{:else}
							<span class="muted">a checklist that is gone</span>
						{/if}
					</div>
					<div class="field">
						<label class="k mono" for="u-day">WHEN</label>
						<span class="inputs">
							<input
								id="u-day"
								type="date"
								value={todo.due_day ?? ''}
								onchange={(e) => actions.updateTodo(id, { due_day: e.currentTarget.value || null })}
							/>
							<label class="sr-only" for="u-time">Time</label>
							<input
								id="u-time"
								type="time"
								value={todo.due_time ?? ''}
								onchange={(e) =>
									actions.updateTodo(id, { due_time: e.currentTarget.value || null })}
							/>
						</span>
					</div>
					<div class="field">
						<span class="k mono">SHOWS AS</span>
						<span>
							A to-do on <a href={resolve('/tasks') + `?item=${id}`}>Tasks</a>, with these things as
							its steps{todo.project ? `, in the project ${todo.project}` : ''}
						</span>
					</div>
					{#if todo.tags}
						<div class="field">
							<span class="k mono">TAGS</span>
							<span class="mono tags">
								{#each splitWords(todo.tags) as t (t)}<span>#{t}</span>{/each}
							</span>
						</div>
					{/if}
					<div class="buttons">
						<a class="btn" data-area="tasks" href={listHref}>Open the checklist itself</a>
						<button type="button" class="btn quiet" onclick={stop}>Stop using it this time</button>
					</div>
				</div>
			</Panel>
		</div>
	</div>
{:else if found.ready}
	<PageHeader kicker="checklists" title="Not in use">
		<TaskViews current="checklists" />
	</PageHeader>
	<p class="when">
		This use is not here. It may have been stopped.
		<a href={resolve('/tasks/checklists')}>See all checklists</a>
	</p>
{/if}

<style>
	.when {
		margin: 8px 0 0;
		color: var(--ink-2);
		font-size: 15px;
	}
	.track {
		height: 8px;
		margin-top: 18px;
		border-radius: 4px;
		background: var(--line-2);
		overflow: hidden;
	}
	.track span {
		display: block;
		height: 8px;
		background: var(--tasks);
	}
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
	.main {
		flex: 1.5 1 480px;
	}
	.side {
		flex: 1 1 340px;
	}
	.group-head {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 34px;
		padding: 0 14px;
		border-top: 1px solid var(--line);
		background: var(--ground);
	}
	.group-head:first-child {
		border-top: 0;
	}
	h3 {
		font-size: 13px;
		font-weight: 600;
	}
	.count {
		margin-left: auto;
		font-size: 12px;
		color: var(--muted);
	}
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 50px;
		padding: 0 8px 0 14px;
		border-top: 1px solid var(--line-3);
	}
	.name {
		flex: 1;
		min-width: 0;
		font-size: 15px;
	}
	.row.done {
		color: var(--muted);
	}
	.row.done .name,
	.row.out .name {
		text-decoration: line-through;
	}
	.row.out {
		color: var(--muted);
	}
	.nobox {
		flex: 0 0 18px;
		height: 18px;
		border: 1.5px dashed var(--dash);
		border-radius: 4px;
	}
	.chip {
		padding: 2px 8px;
		border-radius: var(--radius-xs);
		background: var(--neutral-tint);
		color: var(--ink-2);
		font-size: 12px;
		white-space: nowrap;
	}
	.chip.added {
		background: var(--tasks-tint);
		color: var(--tasks-dark);
	}
	.quiet-btn {
		min-height: 36px;
		padding: 0 10px;
		border: 0;
		border-radius: var(--radius-s);
		background: none;
		color: var(--ink-2);
		font-size: 13px;
	}
	.quiet-btn:hover {
		background: var(--neutral-tint);
	}
	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		padding: 0 14px 0 44px;
		border-top: 1px solid var(--line);
	}
	.add input {
		flex: 1 1 200px;
		min-width: 0;
		min-height: 48px;
		border: 0;
		background: transparent;
		font-size: 15px;
	}
	.add select,
	.inputs input {
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.strip {
		padding: 12px 14px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}
	.change {
		padding: 12px 14px;
		border-top: 1px solid var(--line-3);
	}
	.change:first-of-type {
		border-top: 0;
	}
	.what {
		display: flex;
		align-items: baseline;
		gap: 10px;
	}
	.sign {
		flex: 0 0 14px;
		font-size: 15px;
		font-weight: 500;
		color: var(--tasks-dark);
	}
	.sign.minus {
		color: var(--journal-dark);
	}
	.muted {
		color: var(--muted);
	}
	.ask {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin: 10px 0 0 24px;
	}
	.ask .btn {
		min-height: 38px;
	}
	.decided {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 10px;
		margin: 6px 0 0 24px;
		color: var(--tasks-dark);
	}
	.link {
		min-height: 32px;
		padding: 0 4px;
		border: 0;
		background: none;
		color: var(--ink-2);
		font: inherit;
		text-decoration: underline;
	}
	.empty {
		padding: 12px 14px;
		color: var(--ink-2);
	}
	.foot {
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
		font-size: 13px;
	}
	.about {
		padding: 16px;
	}
	.field {
		display: flex;
		align-items: baseline;
		gap: 12px;
		min-height: 36px;
	}
	.k {
		flex: 0 0 72px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.inputs {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.tags {
		display: inline-flex;
		gap: 8px;
		font-size: 13px;
		color: var(--tags-mid);
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 14px;
	}
</style>
