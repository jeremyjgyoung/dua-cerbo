<script lang="ts">
	// The selected to-do: its fields, its history, and what you can do with it.
	import { actions } from '#lib/actions.js';
	import { splitWords } from '#lib/data/refs.js';
	import { HISTORY_SQL, historyLines, type ChangeRow, type TodoRow } from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { addDays, shortDay, toDay } from '#lib/utils/dates.js';
	import Panel from './Panel.svelte';
	import PersonChip from './PersonChip.svelte';
	import ShareLabel from './ShareLabel.svelte';

	let { todo, ondeleted }: { todo: TodoRow; ondeleted: () => void } = $props();

	const today = $derived(clock.today);
	const history = liveQuery<ChangeRow>(HISTORY_SQL, () => [todo.id], ['change_log']);
	const lines = $derived(historyLines(history.rows, today, (ms) => toDay(new Date(ms))));
	const people = $derived(splitWords(todo.people));
	const done = $derived(todo.done_at !== null);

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

		<div class="history-head mono">HISTORY</div>
		<div class="history">
			{#each lines as l, i (i)}
				<div><span class="when mono">{l.when}</span><span>{l.text}</span></div>
			{/each}
		</div>

		<div class="buttons">
			<button type="button" class="btn solid" onclick={() => actions.setDone(todo.id, !done)}>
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
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 16px;
	}
</style>
