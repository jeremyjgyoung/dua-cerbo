<script lang="ts">
	// Tasks: today, the rest of the week, someday, and the selected to-do.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import Bar from '#lib/bar/Bar.svelte';
	import DoneChart from '#lib/components/DoneChart.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import TaskRow from '#lib/components/TaskRow.svelte';
	import TodoDetail from '#lib/components/TodoDetail.svelte';
	import { habitView } from '#lib/data/habit-view.js';
	import { HABIT_DAYS_SQL, recordsByHabit, type HabitDayRow } from '#lib/data/habits.js';
	import {
		DONE_SINCE_SQL,
		HABITS_SQL,
		ONE_SQL,
		PLANNED_SQL,
		SOMEDAY_SQL,
		TODAY_SQL,
		TODO_TABLES,
		UPCOMING_SQL,
		todayParams,
		type TodoRow
	} from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { addDays, dayRange, durationText, toDay, weekdayName } from '#lib/utils/dates.js';

	const today = $derived(clock.today);

	const todos = liveQuery<TodoRow>(TODAY_SQL, () => todayParams(today), TODO_TABLES);
	const upcoming = liveQuery<TodoRow>(UPCOMING_SQL, () => [today, addDays(today, 6)], TODO_TABLES);
	const someday = liveQuery<TodoRow>(SOMEDAY_SQL, () => [], TODO_TABLES);
	const habitRows = liveQuery<TodoRow>(HABITS_SQL, () => [], TODO_TABLES);
	const habitDays = liveQuery<HabitDayRow>(HABIT_DAYS_SQL, () => [addDays(today, -400)], [
		'habit_days'
	]);
	const doneSince = liveQuery<{ done_at: number }>(
		DONE_SINCE_SQL,
		() => [dayRange(addDays(today, -6))[0]],
		['todos', 'items']
	);
	const planned = liveQuery<{ n: number }>(PLANNED_SQL, () => [addDays(today, -6), today], [
		'todos',
		'items'
	]);

	let showSomeday = $state(false);

	// The selected to-do is in the address, so a link to it can be shared and the back button works.
	const pickedId = $derived(page.url.searchParams.get('item'));
	const fallbackId = $derived(
		(todos.rows.find((t) => t.done_at === null) ?? todos.rows[0] ?? upcoming.rows[0])?.id ?? null
	);
	const selectedId = $derived(pickedId ?? fallbackId);
	const selected = liveQuery<TodoRow>(ONE_SQL, () => [selectedId ?? ''], TODO_TABLES);
	const linkTo = (id: string) => resolve('/tasks') + `?item=${id}`;

	const open = $derived(todos.rows.filter((t) => t.done_at === null).length + upcoming.rows.length);
	const doneToday = $derived(todos.rows.filter((t) => t.done_at !== null).length);
	const noTime = $derived(todos.rows.filter((t) => t.done_at === null && !t.due_time).length);
	const minutes = (rows: TodoRow[]) => rows.reduce((sum, t) => sum + (t.duration_min ?? 0), 0);

	const habits = $derived.by(() => {
		const records = recordsByHabit(habitDays.rows);
		return habitRows.rows
			.map((r) => habitView(r, records.get(r.id), today))
			.filter((h) => h.dueToday);
	});
	const habitsDone = $derived(habits.filter((h) => h.today === 'done').length);
	const bestHabit = $derived([...habits].sort((a, b) => b.streak - a.streak)[0]);

	const doneCounts = $derived.by(() => {
		const counts = [0, 0, 0, 0, 0, 0, 0];
		const start = dayRange(today)[0];
		for (const r of doneSince.rows) {
			const i = 6 - Math.round((start - dayRange(toDay(new Date(r.done_at)))[0]) / 86_400_000);
			if (i >= 0 && i < 7) counts[i]++;
		}
		return counts;
	});
	const doneWeek = $derived(doneCounts.reduce((a, b) => a + b, 0));
	const dayLetters = $derived(
		[6, 5, 4, 3, 2, 1, 0].map((back) => weekdayName(addDays(today, -back)).charAt(0))
	);
</script>

<PageHeader
	kicker={`${open} open · ${doneToday} done today · ${noTime} without a time`}
	title="Tasks"
>
	<a class="btn" data-area="tasks" href={resolve('/tasks/new')}>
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
		New to-do
	</a>
	<div class="views" role="group" aria-label="View" data-area="tasks">
		<a class="btn solid" href={resolve('/tasks')} aria-current="page">Today and week</a>
		<a class="btn quiet" href={resolve('/tasks/habits')}>Habits</a>
	</div>
</PageHeader>

<Bar home="todo" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col main">
		<Panel area="tasks" title="tasks / today">
			{#snippet meta()}<span>
					{doneToday} of {todos.rows.length} · {durationText(minutes(todos.rows))}
				</span>{/snippet}
			<div class="list">
				{#each todos.rows as t (t.id)}
					<TaskRow todo={t} href={linkTo(t.id)} selected={t.id === selectedId} />
				{:else}
					{#if todos.ready}<p class="empty">Nothing is planned for today.</p>{/if}
				{/each}
			</div>
		</Panel>

		<Panel area="tasks" title="tasks / later this week">
			{#snippet meta()}<span>
					{upcoming.rows.length} · {durationText(minutes(upcoming.rows))}
				</span>{/snippet}
			<div class="list">
				{#each upcoming.rows as t (t.id)}
					<TaskRow todo={t} href={linkTo(t.id)} selected={t.id === selectedId} showDay />
				{:else}
					{#if upcoming.ready}<p class="empty">Nothing is planned for the next six days.</p>{/if}
				{/each}
			</div>
		</Panel>

		<div class="strip dashed">
			<span>
				<span class="mono">tasks / someday</span> · {someday.rows.length}
				{someday.rows.length === 1 ? 'to-do' : 'to-dos'} with no date. They stay out of your week until
				you pick one.
			</span>
			{#if someday.rows.length}
				<button
					type="button"
					class="btn small"
					data-area="tasks"
					aria-expanded={showSomeday}
					onclick={() => (showSomeday = !showSomeday)}
				>
					{showSomeday ? 'Hide them' : 'Show them'}
				</button>
			{/if}
		</div>
		{#if showSomeday && someday.rows.length}
			<Panel area="tasks" title="tasks / someday">
				<div class="list">
					{#each someday.rows as t (t.id)}
						<TaskRow todo={t} href={linkTo(t.id)} selected={t.id === selectedId} />
					{/each}
				</div>
			</Panel>
		{/if}

		<div class="strip">
			<span>
				<span class="mono green">tasks / habits</span> ·
				{#if habits.length}
					{habitsDone} of {habits.length} done today.
					{#if bestHabit && bestHabit.streak > 1}{bestHabit.title} is at {bestHabit.streakText} in a row.{/if}
				{:else}
					No habit is due today.
				{/if}
			</span>
			<a class="btn small" data-area="tasks" href={resolve('/tasks/habits')}>Open the tracker</a>
		</div>
	</div>

	<div class="col side">
		{#if selected.rows[0]}
			<TodoDetail
				todo={selected.rows[0]}
				ondeleted={() => goto(resolve('/tasks'), { reset: false })}
			/>
		{/if}

		<Panel area="tasks" title="done / 7 days">
			{#snippet meta()}
				<span>
					{planned.rows[0]
						? `${doneWeek} of ${Math.max(planned.rows[0].n, doneWeek)} planned`
						: doneWeek}
				</span>
			{/snippet}
			<div class="chart">
				<DoneChart counts={doneCounts} labels={dayLetters} height={60} wide />
			</div>
		</Panel>
	</div>
</div>

<style>
	.views {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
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
		flex: 1.7 1 520px;
	}
	.side {
		flex: 1 1 320px;
	}
	.list :global(.row:first-child) {
		border-top: 0;
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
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
	.strip .mono {
		font-size: 12px;
	}
	.green {
		color: var(--tasks-dark);
	}
	.chart {
		padding: 14px 16px 16px;
	}
</style>
