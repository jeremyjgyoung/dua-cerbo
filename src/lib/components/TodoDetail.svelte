<script lang="ts">
	// The selected to-do: its fields, its history, and what you can do with it.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import {
		PROJECT_CHOICES_SQL,
		PROJECT_SECTIONS_SQL,
		PROJECT_TABLES,
		type SectionRow
	} from '#lib/data/projects.js';
	import { splitWords } from '#lib/data/refs.js';
	import {
		HISTORY_SQL,
		STEPS_SQL,
		TODO_TABLES,
		historyLines,
		stepsParams,
		type ChangeRow,
		type TodoRow
	} from '#lib/data/tasks.js';
	import { ITEM_SESSIONS_SQL, TIME_TABLES, type SessionRow } from '#lib/data/time.js';
	import { buildTree, flatten } from '#lib/data/tree.js';
	import { wholeMin } from '#lib/timer/core.js';
	import { timer } from '#lib/timer/timer.svelte.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { addDays, clockTime, durationText, shortDay, toDay } from '#lib/utils/dates.js';
	import Check from './Check.svelte';
	import Panel from './Panel.svelte';
	import PersonChip from './PersonChip.svelte';
	import ShareLabel from './ShareLabel.svelte';

	let {
		todo,
		ondeleted,
		linkTo = undefined
	}: {
		todo: TodoRow;
		ondeleted: () => void;
		/** Where a step's title links to, so a step can be selected from here. */
		linkTo?: (id: string) => string;
	} = $props();

	const today = $derived(clock.today);
	const history = liveQuery<ChangeRow>(HISTORY_SQL, () => [todo.id], ['change_log']);
	const lines = $derived(historyLines(history.rows, today, (ms) => toDay(new Date(ms))));
	const people = $derived(splitWords(todo.people));
	const done = $derived(todo.done_at !== null);

	// Its steps, at every level, in the order to show them.
	const below = liveQuery<TodoRow>(STEPS_SQL, () => stepsParams([todo.id]), TODO_TABLES);
	const stepRows = $derived(flatten(buildTree([todo], below.rows)).slice(1));
	// The steps of a checklist in use keep the order of the checklist, and are left out, not deleted.
	const isUse = $derived(todo.checklist_id !== null);
	const besideOf = (step: TodoRow) =>
		stepRows.filter((x) => x.todo.parent_id === step.parent_id).map((x) => x.todo.id);
	async function removeStep(step: TodoRow) {
		if (isUse && step.parent_id === todo.id) return actions.leaveOut(step.id);
		if (step.steps > 0 && !confirm(`Delete "${step.title}" and its steps?`)) return;
		await actions.deleteItem(step.id);
	}
	// The projects it can go into, and the sections of the one it is in.
	const projects = liveQuery<{ id: string; title: string }>(
		PROJECT_CHOICES_SQL,
		() => [],
		PROJECT_TABLES
	);
	const sections = liveQuery<SectionRow>(
		PROJECT_SECTIONS_SQL,
		() => [todo.project_id ?? ''],
		PROJECT_TABLES
	);
	async function saveAsChecklist() {
		const id = await actions.saveAsChecklist(todo.id);
		if (id) await goto(resolve('/tasks/checklists') + `?list=${id}`);
	}
	async function makeProject() {
		if (await actions.todoToProject(todo.id)) {
			await goto(resolve('/tasks/projects/[id]', { id: todo.id }));
		}
	}

	// Time tracked on it.
	const sessions = liveQuery<SessionRow>(ITEM_SESSIONS_SQL, () => [todo.id], TIME_TABLES);
	const timing = $derived(timer.isTiming(todo.id));
	const going = $derived(timer.isGoing(todo.id));
	const held = $derived(timer.isOn(todo.id) && !going);
	function removeSession(s: SessionRow) {
		const min = durationText(wholeMin(s.ended_at! - s.started_at));
		if (confirm(`Take away these ${min} of tracked time? This cannot be undone.`)) {
			void timer.removeSession(s.id);
		}
	}
	const trackedMin = $derived(wholeMin(timer.trackedMs(todo.id)));
	const sessionDay = (ms: number) => {
		const day = toDay(new Date(ms));
		return day === today ? 'Today' : shortDay(day);
	};
	let manual = $state<number | null>(null);
	async function addTime(e: SubmitEvent) {
		e.preventDefault();
		if (!manual) return;
		await timer.addManual(todo.id, manual);
		manual = null;
	}

	let newStep = $state('');
	let tooDeep = $state(false);
	async function addStep(e: SubmitEvent) {
		e.preventDefault();
		if (!newStep.trim()) return;
		const id = await actions.addStep(todo.id, newStep);
		tooDeep = id === null;
		if (id) newStep = '';
	}

	const ESTIMATES = [5, 10, 15, 20, 30, 45, 60, 90, 120];
	const tagText = $derived(
		splitWords(todo.tags)
			.map((t) => '#' + t)
			.join(' ')
	);

	function saveTitle(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value && value !== todo.title) void actions.updateTodo(todo.id, { title: value });
	}
	function saveTags(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value;
		const tags = value
			.split(/[\s,]+/)
			.map((t) => t.replace(/^#/, '').toLowerCase())
			.filter(Boolean);
		if (tags.join(' ') !== splitWords(todo.tags).join(' '))
			void actions.updateTodo(todo.id, { tags });
	}
	const blurOnEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
	};
	async function remove() {
		if (!confirm(`Delete "${todo.title}"?`)) return;
		await actions.deleteItem(todo.id);
		ondeleted();
	}
</script>

<Panel area="tasks" title="task / selected">
	{#snippet meta()}<span>{done ? 'done' : 'open'}</span>{/snippet}
	<div class="body">
		{#key todo.id}
			<label class="sr-only" for="d-title">Title</label>
			<input
				id="d-title"
				class="title serif"
				type="text"
				value={todo.title}
				onblur={saveTitle}
				onkeydown={blurOnEnter}
			/>

			{#if todo.step_of}
				<p class="under">
					<span>A step of <strong>{todo.step_of}</strong></span>
					<button type="button" class="link" onclick={() => actions.nestOut(todo.id)}>
						Move it out
					</button>
				</p>
			{/if}

			{#if todo.steps > 0}
				<div
					class="progress"
					role="img"
					aria-label={`${todo.steps_done} of ${todo.steps} steps done`}
				>
					<span style:width={`${Math.round((todo.steps_done / todo.steps) * 100)}%`}></span>
				</div>
			{/if}
			<div class="steps-head mono">
				STEPS{#if todo.steps > 0}&nbsp;· {todo.steps_done} OF {todo.steps}{/if}
			</div>
			<div class="steps">
				{#each stepRows as r (r.todo.id)}
					<div
						class="step"
						class:done={r.todo.done_at !== null}
						style:padding-left={`${(r.depth - 1) * 26}px`}
					>
						<Check
							checked={r.todo.done_at !== null}
							label={`Done: ${r.todo.title}`}
							onchange={(c: boolean) => void actions.setDone(r.todo.id, c)}
						/>
						{#if linkTo}
							<a class="step-name" href={linkTo(r.todo.id)}>{r.todo.title}</a>
						{:else}
							<span class="step-name">{r.todo.title}</span>
						{/if}
						{#if !(isUse && r.depth === 1)}
							{@const beside = besideOf(r.todo)}
							<button
								type="button"
								class="step-btn"
								aria-label={`Move ${r.todo.title} earlier`}
								disabled={beside[0] === r.todo.id}
								onclick={() => actions.moveTodo(r.todo.id, -1)}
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
								class="step-btn"
								aria-label={`Move ${r.todo.title} later`}
								disabled={beside[beside.length - 1] === r.todo.id}
								onclick={() => actions.moveTodo(r.todo.id, 1)}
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
						{/if}
						<button
							type="button"
							class="step-btn"
							aria-label={isUse && r.depth === 1
								? `Leave out ${r.todo.title} this time`
								: `Delete the step ${r.todo.title}`}
							onclick={() => removeStep(r.todo)}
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
								stroke-linejoin="round"
							>
								<path d="M2 2l6 6M8 2l-6 6" />
							</svg>
						</button>
					</div>
				{/each}
				<form class="step-add" onsubmit={addStep}>
					<label class="sr-only" for="d-step">Add a step</label>
					<input id="d-step" type="text" placeholder="Add a step" bind:value={newStep} />
				</form>
				{#if tooDeep}
					<p class="deep" role="status">
						Three levels is the limit. If it needs more, make it a project.
					</p>
				{/if}
			</div>

			<div class="fields">
				<div class="field">
					<span class="name mono">WHEN</span>
					<div class="choices">
						<button
							type="button"
							class="btn small quiet"
							aria-pressed={todo.due_day === today}
							onclick={() => actions.updateTodo(todo.id, { due_day: today })}
						>
							Today
						</button>
						<button
							type="button"
							class="btn small quiet"
							aria-pressed={todo.due_day === addDays(today, 1)}
							onclick={() => actions.updateTodo(todo.id, { due_day: addDays(today, 1) })}
						>
							Tomorrow
						</button>
						<button
							type="button"
							class="btn small quiet"
							aria-pressed={todo.due_day === null}
							onclick={() => actions.updateTodo(todo.id, { due_day: null, due_time: null })}
						>
							Someday
						</button>
						<label class="sr-only" for="d-day">Day</label>
						<input
							id="d-day"
							type="date"
							value={todo.due_day ?? ''}
							onchange={(e) =>
								actions.updateTodo(todo.id, { due_day: e.currentTarget.value || null })}
						/>
					</div>
				</div>
				<div class="field">
					<label class="name mono" for="d-time">TIME</label>
					<div class="choices">
						<input
							id="d-time"
							type="time"
							value={todo.due_time ?? ''}
							onchange={(e) =>
								actions.updateTodo(todo.id, { due_time: e.currentTarget.value || null })}
						/>
						{#if todo.due_time}
							<button
								type="button"
								class="btn small quiet"
								onclick={() => actions.updateTodo(todo.id, { due_time: null })}
							>
								No time
							</button>
							<span class="note mono">on the calendar</span>
						{/if}
					</div>
				</div>
				<div class="field">
					<label class="name mono" for="d-est">ESTIMATE</label>
					<select
						id="d-est"
						value={todo.duration_min ?? ''}
						onchange={(e) =>
							actions.updateTodo(todo.id, { duration_min: Number(e.currentTarget.value) || null })}
					>
						<option value="">none</option>
						{#each ESTIMATES as m (m)}<option value={m}>
								{m < 60 ? `${m} min` : `${m / 60} h`}
							</option>{/each}
						{#if todo.duration_min && !ESTIMATES.includes(todo.duration_min)}<option
								value={todo.duration_min}
							>
								{todo.duration_min} min
							</option>{/if}
					</select>
				</div>
				{#if !todo.step_of}
					<div class="field">
						<label class="name mono" for="d-project">IN</label>
						<div class="choices">
							<select
								id="d-project"
								value={todo.project_id ?? ''}
								onchange={(e) =>
									actions.updateTodo(todo.id, { project_id: e.currentTarget.value || null })}
							>
								<option value="">No project</option>
								{#each projects.rows as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
								{#if todo.project_id && !projects.rows.some((p) => p.id === todo.project_id)}
									<option value={todo.project_id}>{todo.project}</option>
								{/if}
							</select>
							{#if todo.project_id && sections.rows.length}
								<label class="sr-only" for="d-section">Section</label>
								<select
									id="d-section"
									value={todo.section_id ?? ''}
									onchange={(e) =>
										actions.updateTodo(todo.id, { section_id: e.currentTarget.value || null })}
								>
									<option value="">No section</option>
									{#each sections.rows as s (s.id)}<option value={s.id}>{s.name}</option>{/each}
								</select>
							{/if}
						</div>
					</div>
				{/if}
				<div class="field">
					<label class="name mono" for="d-tags">TAGS</label>
					<input
						id="d-tags"
						class="mono tags"
						type="text"
						value={tagText}
						placeholder="#tag"
						onblur={saveTags}
						onkeydown={blurOnEnter}
					/>
				</div>
				{#if people.length}
					<div class="field">
						<span class="name mono">MENTIONS</span>
						<span class="chips">
							{#each people as p (p)}<PersonChip handle={p} small />{/each}
						</span>
					</div>
				{/if}
				<div class="field">
					<span class="name mono">SHARED</span>
					<ShareLabel itemId={todo.id} />
				</div>
			</div>
		{/key}

		{#if !todo.repeat}
			<div class="history-head mono">
				TIME ON THIS TO-DO{trackedMin > 0 || timing
					? ` · ${durationText(trackedMin)}${todo.duration_min ? ` OF ${durationText(todo.duration_min)}` : ''}`
					: ''}
			</div>
			<div class="history">
				{#each sessions.rows.slice(0, 6) as s (s.id)}
					<div>
						<span class="when mono">{sessionDay(s.started_at)}</span>
						<span class="grow">
							{s.kind === 'focus'
								? 'A focus block'
								: s.kind === 'manual'
									? 'Added by hand'
									: 'Stopwatch'},
							{clockTime(s.started_at)} to {s.ended_at === null ? 'now' : clockTime(s.ended_at)}
						</span>
						<span class="mono dur">
							{s.ended_at === null ? 'running' : durationText(wholeMin(s.ended_at - s.started_at))}
						</span>
						{#if s.ended_at !== null}
							<button
								type="button"
								class="x"
								aria-label={`Take away the time from ${clockTime(s.started_at)} to ${clockTime(s.ended_at)}`}
								onclick={() => removeSession(s)}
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
						{:else}
							<span class="x" aria-hidden="true"></span>
						{/if}
					</div>
				{:else}
					<div class="none">No time tracked yet.</div>
				{/each}
			</div>
			<form class="manual" onsubmit={addTime}>
				<label class="sr-only" for="d-min">Minutes to add</label>
				<input id="d-min" type="number" min="1" max="600" placeholder="min" bind:value={manual} />
				<button type="submit" class="link" disabled={!manual}>Add time by hand</button>
			</form>
		{/if}

		<div class="history-head mono">HISTORY</div>
		<div class="history">
			{#each lines as l, i (i)}
				<div><span class="when mono">{l.when}</span><span>{l.text}</span></div>
			{/each}
		</div>

		<div class="buttons">
			{#if !done && !todo.repeat}
				<button type="button" class="btn solid" onclick={() => timer.toggle(todo.id)}>
					{going ? 'Pause the timer' : held ? 'Go on with the timer' : 'Start the timer'}
				</button>
			{/if}
			<button
				type="button"
				class="btn"
				class:solid={done || !!todo.repeat}
				onclick={() => actions.setDone(todo.id, !done)}
			>
				{done ? 'Open again' : 'Mark done'}
			</button>
			{#if !done && todo.due_day !== addDays(today, 1)}
				<button
					type="button"
					class="btn"
					onclick={() => actions.updateTodo(todo.id, { due_day: addDays(today, 1) })}
				>
					Move to {shortDay(addDays(today, 1))}
				</button>
			{/if}
			{#if todo.checklist_id}
				<a class="btn" href={resolve('/tasks/checklists/use/[id]', { id: todo.id })}>
					Open as a checklist
				</a>
			{:else if !todo.repeat && todo.steps > 0}
				{#if !todo.step_of}
					<button type="button" class="btn" onclick={makeProject}>Make it a project</button>
				{/if}
				<button type="button" class="btn" onclick={saveAsChecklist}>Save as a checklist</button>
			{/if}
			<button type="button" class="btn quiet" onclick={remove}>Delete</button>
		</div>
	</div>
</Panel>

<style>
	.body {
		padding: 16px;
	}
	.title {
		display: block;
		width: 100%;
		padding: 0 0 4px;
		border: 0;
		border-bottom: 1px solid var(--line-3);
		border-radius: 0;
		background: transparent;
		font-size: 24px;
		line-height: 1.25;
		font-weight: 600;
	}
	.under {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 4px 12px;
		margin-top: 8px;
		color: var(--ink-2);
		font-size: 13px;
	}
	.link {
		min-height: 32px;
		padding: 0 2px;
		border: 0;
		background: none;
		color: var(--tasks-dark);
		font: inherit;
		text-decoration: underline;
	}
	.progress {
		height: 8px;
		margin-top: 12px;
		border-radius: 3px;
		background: var(--line-2);
		overflow: hidden;
	}
	.progress span {
		display: block;
		height: 8px;
		background: var(--tasks);
	}
	.steps-head {
		margin-top: 14px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.steps {
		margin-top: 4px;
	}
	.step {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 38px;
	}
	.step-name {
		flex: 1;
		min-width: 0;
		color: inherit;
		text-decoration: none;
	}
	.step-btn {
		flex: 0 0 28px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 28px;
		margin-left: -6px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-s);
		background: none;
		color: var(--muted);
	}
	.step-btn:hover:not(:disabled),
	.step-btn:focus-visible {
		color: var(--ink);
		background: var(--line-3);
	}
	.step-btn:disabled {
		opacity: 0.3;
	}
	.step a:hover {
		text-decoration: underline;
	}
	.step.done {
		color: var(--muted);
	}
	.step.done .step-name {
		text-decoration: line-through;
	}
	.step-add input {
		display: block;
		width: 100%;
		min-height: 38px;
		padding: 0 0 0 28px;
		border: 0;
		border-bottom: 1px solid var(--line);
		border-radius: 0;
		background: transparent;
	}
	.deep {
		margin-top: 6px;
		font-size: 13px;
		color: var(--journal-dark);
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 14px;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 36px;
	}
	.name {
		flex: 0 0 72px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.choices {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px;
	}
	.choices .btn[aria-pressed='true'] {
		background: var(--tasks);
		color: #fff;
		font-weight: 600;
	}
	input[type='date'],
	input[type='time'],
	select,
	.tags {
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.tags {
		flex: 1;
		min-width: 0;
		font-size: 13px;
		color: var(--tags-mid);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.note {
		padding: 2px 6px;
		border-radius: var(--radius-xs);
		background: var(--calendar-tint);
		color: var(--calendar-dark);
		font-size: 12px;
	}
	.history-head {
		margin-top: 16px;
		padding-top: 12px;
		border-top: 1px solid var(--line-3);
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.history {
		display: flex;
		flex-direction: column;
		gap: 6px;
		margin-top: 8px;
		font-size: 13px;
	}
	.history div {
		display: flex;
		gap: 12px;
	}
	.when {
		flex: 0 0 52px;
		font-size: 12px;
		color: var(--muted);
	}
	.grow {
		flex: 1;
		min-width: 0;
	}
	.dur {
		font-size: 12px;
	}
	.none {
		color: var(--muted);
	}
	.x {
		flex: 0 0 24px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 24px;
		margin: -3px -4px -3px -6px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-s);
		background: none;
		color: var(--muted);
	}
	button.x:hover,
	button.x:focus-visible {
		color: var(--ink);
		background: var(--line-3);
	}
	.manual {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 6px;
	}
	.manual input {
		width: 72px;
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.manual .link:disabled {
		color: var(--muted);
		text-decoration: none;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 16px;
	}
</style>
