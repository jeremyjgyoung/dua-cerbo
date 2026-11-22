<script lang="ts">
	// One to-do in a list: tick box, title, tags, estimate and time.
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import type { TodoRow } from '#lib/data/tasks.js';
	import { splitWords } from '#lib/data/refs.js';
	import { stepCount } from '#lib/data/tree.js';
	import { wholeMin } from '#lib/timer/core.js';
	import { timer } from '#lib/timer/timer.svelte.js';
	import { clockTime, durationText, shortDay } from '#lib/utils/dates.js';
	import Check from './Check.svelte';
	import PersonChip from './PersonChip.svelte';

	let {
		todo,
		href = undefined,
		selected = false,
		fresh = false,
		showDay = false,
		tree = false,
		depth = 0,
		hasSteps = false,
		open = false,
		ontoggle = undefined,
		hideProject = false
	}: {
		todo: TodoRow;
		/** Where the title links to. */
		href?: string;
		selected?: boolean;
		/** Just added: shown with a light background. */
		fresh?: boolean;
		/** Show the day with the time, for lists that span several days. */
		showDay?: boolean;
		/** The row is in a list that shows steps: it keeps room for the arrow that opens them. */
		tree?: boolean;
		/** 0 for a to-do at the top of the list, 1 for a step, 2 for a step of a step. */
		depth?: number;
		hasSteps?: boolean;
		/** Its steps are shown under it. */
		open?: boolean;
		ontoggle?: () => void;
		/** On a project's own screen the row does not name the project again. */
		hideProject?: boolean;
	} = $props();

	const done = $derived(todo.done_at !== null);
	const tags = $derived(splitWords(todo.tags));
	const people = $derived(splitWords(todo.people));
	const slot = $derived.by(() => {
		if (todo.done_at !== null) return `done ${clockTime(todo.done_at)}`;
		const day = showDay && todo.due_day ? shortDay(todo.due_day) : '';
		if (todo.due_time) return day ? `${day} ${todo.due_time}` : todo.due_time;
		return day || 'no time';
	});
	const placed = $derived(!done && todo.due_time !== null);
	const count = $derived(stepCount(todo));
	// The timer: a to-do that is open can be timed, and time already tracked shows beside the estimate.
	const canTime = $derived(!done && todo.kind === 'todo' && !todo.repeat);
	const timing = $derived(timer.isTiming(todo.id));
	// The button follows the timer, not the session: in a break from this to-do it still pauses.
	const going = $derived(timer.isGoing(todo.id));
	const held = $derived(timer.isOn(todo.id) && !going);
	const trackedMin = $derived(wholeMin(timer.trackedMs(todo.id)));
	const timeText = $derived(
		[
			trackedMin > 0 || timing ? durationText(trackedMin) : '',
			todo.duration_min ? durationText(todo.duration_min) : ''
		]
			.filter(Boolean)
			.join(' / ')
	);
	// A thing to buy that has this day opens on the To buy screen.
	const isClip = $derived(todo.kind === 'buy');
	const link = $derived(isClip ? resolve('/tasks/buy') + `?item=${todo.id}` : href);
	// A step has no time of its own unless it was given a day.
	const plain = $derived(depth > 0 && !done && !todo.due_day);
</script>

<div
	class="row"
	class:done
	class:selected
	class:fresh
	class:step={depth > 0}
	data-todo={todo.id}
	style:padding-left={depth > 0 ? `${14 + depth * 28}px` : undefined}
>
	{#if tree}
		{#if hasSteps}
			<button
				type="button"
				class="caret"
				aria-expanded={open}
				aria-label={`${open ? 'Hide' : 'Show'} the steps of ${todo.title}`}
				onclick={ontoggle}
			>
				<svg
					class:open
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
					<path d="M4 2l4 4-4 4" />
				</svg>
			</button>
		{:else}
			<span class="caret" aria-hidden="true"></span>
		{/if}
	{/if}
	<Check
		checked={done}
		label={`Done: ${todo.title}`}
		onchange={(c: boolean) => void actions.setDone(todo.id, c)}
	/>
	<span class="what">
		{#if link}
			<a class="title" href={link} aria-current={selected ? 'true' : undefined}>{todo.title}</a>
		{:else}
			<span class="title">{todo.title}</span>
		{/if}
		{#if count}<span class="count mono">{count}</span>{/if}
		{#if depth === 0 && todo.step_of}<span class="of">in {todo.step_of}</span>{/if}
	</span>
	{#if todo.project && todo.project_id && !hideProject}
		<a class="project" href={resolve('/tasks/projects/[id]', { id: todo.project_id })}>
			<span class="mark" aria-hidden="true"></span>{todo.project}
		</a>
	{/if}
	{#if isClip}<span class="project"><span class="mark" aria-hidden="true"></span>to buy</span>{/if}
	{#if todo.checklist_id}
		<a class="project" href={resolve('/tasks/checklists/use/[id]', { id: todo.id })}>
			<svg
				aria-hidden="true"
				width="11"
				height="11"
				viewBox="0 0 12 12"
				fill="none"
				stroke="var(--tasks)"
				stroke-width="1.6"
				stroke-linecap="round"
				stroke-linejoin="round"
			>
				<path d="M1.5 3l1 1 1.5-2M1.5 8.5l1 1 1.5-2M6.5 3.2h4M6.5 8.7h4" />
			</svg>
			checklist
		</a>
	{/if}
	{#if tags.length || people.length}
		<span class="tags mono">
			{#each tags as t (t)}<span>#{t}</span>{/each}
			{#each people as p (p)}<PersonChip handle={p} small />{/each}
		</span>
	{/if}
	<span class="est mono" class:timing>{timeText}</span>
	<span class="slot mono" class:placed class:wide={showDay} class:plain>{plain ? '' : slot}</span>
	{#if tree}
		{#if canTime}
			<button
				type="button"
				class="play"
				class:on={going}
				aria-label={going
					? `Pause the timer on ${todo.title}`
					: held
						? `Go on timing ${todo.title}`
						: `Start timing ${todo.title}`}
				onclick={() => timer.toggle(todo.id)}
			>
				<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12" fill="currentColor">
					{#if going}
						<rect x="2" y="1.5" width="3" height="9" rx="1" /><rect
							x="7"
							y="1.5"
							width="3"
							height="9"
							rx="1"
						/>
					{:else}
						<path d="M3 1.6v8.8a.6.6 0 0 0 .9.5l7-4.4a.6.6 0 0 0 0-1L3.9 1.1a.6.6 0 0 0-.9.5z" />
					{/if}
				</svg>
			</button>
		{:else}
			<span class="play none" aria-hidden="true"></span>
		{/if}
	{/if}
</div>

<style>
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 46px;
		padding: 6px 14px;
		border-top: 1px solid var(--line-3);
	}
	.row.selected,
	.row.fresh {
		background: var(--tasks-wash);
	}
	.row.step {
		min-height: 40px;
	}
	.caret {
		flex: 0 0 28px;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 34px;
		margin: 0 -6px 0 -8px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-xs);
		background: none;
		color: var(--ink-2);
	}
	.caret svg {
		transition: none;
	}
	.caret svg.open {
		transform: rotate(90deg);
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.title {
		color: inherit;
		text-decoration: none;
	}
	.count,
	.of {
		margin-left: 6px;
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.done .title {
		text-decoration: line-through;
	}
	a.title:hover {
		text-decoration: underline;
	}
	.selected .title {
		font-weight: 600;
	}
	.done {
		color: var(--muted);
	}
	.project {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		max-width: 180px;
		padding: 2px 8px;
		border-radius: var(--radius-xs);
		background: var(--neutral-tint);
		color: var(--ink);
		font-size: 12px;
		text-decoration: none;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
	}
	.mark {
		flex: 0 0 7px;
		height: 7px;
		border: 1.5px solid var(--tasks);
		border-radius: 2px;
	}
	.tags {
		display: inline-flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: 0 8px;
		font-size: 12px;
		color: var(--tags-mid);
	}
	.done .tags {
		color: inherit;
	}
	.est {
		flex: 0 0 auto;
		min-width: 40px;
		text-align: right;
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.est.timing {
		color: var(--tasks-dark);
		font-weight: 500;
	}
	.play {
		flex: 0 0 34px;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 34px;
		margin-right: -6px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		color: var(--tasks-dark);
	}
	.play.on {
		border-color: var(--tasks);
		background: var(--tasks);
		color: #fff;
	}
	.play.none {
		border-color: transparent;
		background: none;
	}
	.slot {
		flex: 0 0 76px;
		padding: 3px 0;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-xs);
		text-align: center;
		font-size: 12px;
		color: var(--muted);
	}
	.slot.wide {
		flex-basis: 92px;
	}
	.slot.placed {
		border: 1px solid transparent;
		background: var(--calendar-tint);
		color: var(--calendar-dark);
	}
	.done .slot,
	.slot.plain {
		border-color: transparent;
	}
	@media (max-width: 560px) {
		.tags,
		.project,
		.est:empty,
		.slot.plain,
		.play.none {
			display: none;
		}
	}
</style>
