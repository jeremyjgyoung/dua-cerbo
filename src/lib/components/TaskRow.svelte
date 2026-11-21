<script lang="ts">
	// One to-do in a list: tick box, title, tags, estimate and time.
	import { actions } from '#lib/actions.js';
	import type { TodoRow } from '#lib/data/tasks.js';
	import { splitWords } from '#lib/data/refs.js';
	import { clockTime, durationText, shortDay } from '#lib/utils/dates.js';
	import Check from './Check.svelte';
	import PersonChip from './PersonChip.svelte';

	let {
		todo,
		href = undefined,
		selected = false,
		fresh = false,
		showDay = false
	}: {
		todo: TodoRow;
		/** Where the title links to. */
		href?: string;
		selected?: boolean;
		/** Just added: shown with a light background. */
		fresh?: boolean;
		/** Show the day with the time, for lists that span several days. */
		showDay?: boolean;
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
</script>

<div class="row" class:done class:selected class:fresh>
	<Check
		checked={done}
		label={`Done: ${todo.title}`}
		onchange={(c: boolean) => void actions.setDone(todo.id, c)}
	/>
	{#if href}
		<a class="title" {href} aria-current={selected ? 'true' : undefined}>{todo.title}</a>
	{:else}
		<span class="title">{todo.title}</span>
	{/if}
	{#if tags.length || people.length}
		<span class="tags mono">
			{#each tags as t (t)}<span>#{t}</span>{/each}
			{#each people as p (p)}<PersonChip handle={p} small />{/each}
		</span>
	{/if}
	<span class="est mono">{todo.duration_min ? durationText(todo.duration_min) : ''}</span>
	<span class="slot mono" class:placed class:wide={showDay}>{slot}</span>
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
	.title {
		flex: 1;
		min-width: 0;
		color: inherit;
		text-decoration: none;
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
	.done .title {
		text-decoration: line-through;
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
		flex: 0 0 40px;
		text-align: right;
		font-size: 12px;
		color: var(--muted);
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
	.done .slot {
		border-color: transparent;
	}
	@media (max-width: 560px) {
		.tags {
			display: none;
		}
	}
</style>
