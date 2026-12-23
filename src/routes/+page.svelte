<script lang="ts">
	// Today: the dashboard. Each widget is a panel that reads a live query.
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import DoneChart from '#lib/components/DoneChart.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import TaskTree from '#lib/components/TaskTree.svelte';
	import TrackerAlerts from '#lib/components/TrackerAlerts.svelte';
	import { habitView } from '#lib/data/habit-view.js';
	import { HABIT_DAYS_SQL, recordsByHabit, type HabitDayRow } from '#lib/data/habits.js';
	import {
		EVENTS_DAY_SQL,
		JOURNAL_BEFORE_SQL,
		JOURNAL_COUNT_SQL,
		JOURNAL_DAY_SQL,
		NAV_COUNTS_SQL,
		NOTES_RECENT_SQL,
		SAVED_COUNTS_SQL,
		SAVED_NEXT_SQL,
		TAG_ITEMS_SQL,
		ago,
		type EventRow,
		type JournalRow,
		type NavCounts,
		type NoteRow,
		type SavedRow,
		type TagItemRow,
		TASK_VIEW_COUNTS_SQL,
		TASK_VIEW_TABLES
	} from '#lib/data/overview.js';
	import { TAGS_FIND_SQL, type TagHit } from '#lib/data/search.js';
	import {
		DONE_SINCE_SQL,
		HABITS_SQL,
		PLANNED_SQL,
		TODAY_SQL,
		TODO_TABLES,
		todayParams,
		type TodoRow
	} from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { areaById, kindOf, type ItemKind } from '#lib/design/kinds.js';
	import { itemHref } from '#lib/design/links.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import {
		addDays,
		dayOfYear,
		dayRange,
		durationText,
		fromMinutes,
		longDay,
		shortDay,
		toDay,
		toMinutes,
		weekdayName,
		weekNumber
	} from '#lib/utils/dates.js';
	import { tagLine } from '#lib/utils/fields.js';

	const today = $derived(clock.today);

	// ---- tasks and habits ----
	const todos = liveQuery<TodoRow>(TODAY_SQL, () => todayParams(today), TODO_TABLES);
	const lists = liveQuery<Record<string, number>>(TASK_VIEW_COUNTS_SQL, () => [], TASK_VIEW_TABLES);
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

	const doneToday = $derived(todos.rows.filter((t) => t.done_at !== null).length);
	const minutesToday = $derived(todos.rows.reduce((sum, t) => sum + (t.duration_min ?? 0), 0));
	const habits = $derived.by(() => {
		const records = recordsByHabit(habitDays.rows);
		return habitRows.rows
			.map((r) => habitView(r, records.get(r.id), today))
			.filter((h) => h.dueToday);
	});
	const habitsDone = $derived(habits.filter((h) => h.today === 'done').length);
	const doneCounts = $derived.by(() => {
		const counts = [0, 0, 0, 0, 0, 0, 0];
		for (const r of doneSince.rows) {
			const i =
				6 - Math.round((dayRange(today)[0] - dayRange(toDay(new Date(r.done_at)))[0]) / 86_400_000);
			if (i >= 0 && i < 7) counts[i]++;
		}
		return counts;
	});
	const doneWeek = $derived(doneCounts.reduce((a, b) => a + b, 0));

	// ---- calendar ----
	const events = liveQuery<EventRow>(EVENTS_DAY_SQL, () => [today], [
		'events',
		'items',
		'item_people',
		'people'
	]);
	const DAY_START = 8 * 60;
	const DAY_END = 19 * 60;

	interface Block {
		start: number;
		length: number;
		title: string;
		type: 'event' | 'task' | 'free';
	}
	const dayPlan = $derived.by(() => {
		const blocks: Block[] = [];
		for (const e of events.rows) {
			if (e.time)
				blocks.push({
					start: toMinutes(e.time),
					length: e.duration_min ?? 30,
					title: e.title,
					type: 'event'
				});
		}
		for (const t of todos.rows) {
			if (t.due_time && t.done_at === null) {
				blocks.push({
					start: toMinutes(t.due_time),
					length: t.duration_min ?? 30,
					title: t.title,
					type: 'task'
				});
			}
		}
		blocks.sort((a, b) => a.start - b.start);

		// Free time: the gaps of 45 minutes or more inside the working day.
		const out: Block[] = [];
		let cursor = DAY_START + 60;
		let eventMin = 0;
		let taskMin = 0;
		for (const b of blocks) {
			if (b.start - cursor >= 45 && b.start <= DAY_END) {
				out.push({
					start: cursor,
					length: b.start - cursor,
					title: `free ${durationText(b.start - cursor)}`,
					type: 'free'
				});
			}
			out.push(b);
			if (b.type === 'event') eventMin += b.length;
			else taskMin += b.length;
			cursor = Math.max(cursor, b.start + b.length);
		}
		if (DAY_END - cursor >= 45) {
			out.push({
				start: cursor,
				length: DAY_END - cursor,
				title: `free ${durationText(DAY_END - cursor)}`,
				type: 'free'
			});
		}
		const freeMin = Math.max(0, DAY_END - DAY_START - eventMin - taskMin);
		return { blocks: out, eventMin, taskMin, freeMin };
	});
	const allDay = $derived(events.rows.filter((e) => !e.time));

	// ---- journal ----
	const entry = liveQuery<JournalRow>(JOURNAL_DAY_SQL, () => [today], ['items', 'journals']);
	const before = liveQuery<JournalRow>(JOURNAL_BEFORE_SQL, () => [today], ['items', 'journals']);
	const written = liveQuery<{ n: number }>(JOURNAL_COUNT_SQL, () => [addDays(today, -6), today], [
		'items',
		'journals'
	]);

	let draft = $state('');
	let editing = false;
	let saveTimer: ReturnType<typeof setTimeout> | null = null;
	$effect(() => {
		// Show what is stored, unless the person is typing right now.
		const stored = entry.rows[0]?.body ?? '';
		if (!editing) draft = stored;
	});
	function saveNow() {
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = null;
		return actions.saveJournal(today, draft);
	}
	function onJournalInput(e: Event) {
		editing = true;
		draft = (e.currentTarget as HTMLTextAreaElement).value;
		if (saveTimer) clearTimeout(saveTimer);
		saveTimer = setTimeout(() => void saveNow(), 700);
	}
	async function onJournalBlur() {
		await saveNow();
		editing = false;
	}

	// ---- notes, tag, saved ----
	const notes = liveQuery<NoteRow>(NOTES_RECENT_SQL, () => [4], ['items', 'item_tags', 'tags']);
	const counts = liveQuery<NavCounts>(NAV_COUNTS_SQL, () => [], ['items', 'todos']);
	const topTags = liveQuery<TagHit>(TAGS_FIND_SQL, () => ['%', 1], ['tags', 'item_tags', 'items']);
	const lensTag = $derived(page.url.searchParams.get('tag') ?? topTags.rows[0]?.name ?? null);
	const tagItems = liveQuery<TagItemRow>(TAG_ITEMS_SQL, () => [lensTag ?? ''], [
		'items',
		'item_tags',
		'tags',
		'journals'
	]);
	const lensGroups = $derived.by(() => {
		const order: ItemKind[] = [
			'project',
			'todo',
			'checklist',
			'buy',
			'note',
			'journal',
			'saved',
			'event',
			'capture'
		];
		return order
			.map((kind) => ({ kind, items: tagItems.rows.filter((r) => r.kind === kind) }))
			.filter((g) => g.items.length > 0);
	});
	const saved = liveQuery<SavedRow>(SAVED_NEXT_SQL, () => [3], [
		'items',
		'media',
		'item_tags',
		'tags'
	]);
	const savedCounts = liveQuery<{ total: number; waiting: number }>(SAVED_COUNTS_SQL, () => [], [
		'items',
		'media'
	]);

	const shortOf = (ms: number) => {
		const d = toDay(new Date(ms));
		return shortDay(d);
	};
	const statusText = { todo: 'not started', going: 'started', done: 'finished' } as const;
</script>

<svelte:head><title>Today · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={`${today.slice(0, 4)} · week ${weekNumber(today)} · day ${dayOfYear(today)}`}
	title={longDay(today)}
>
	<span class="stat mono" data-area="tasks">{todos.rows.length} planned · {doneToday} done</span>
	<span class="stat mono" data-area="calendar">{durationText(dayPlan.freeMin)} free</span>
	<span class="stat mono" data-area="today">{habitsDone} of {habits.length} habits</span>
</PageHeader>

<Bar full />

<TrackerAlerts />

<div class="row first">
	<Panel area="tasks" title="tasks / today" id="tasks">
		{#snippet meta()}
			<span>{doneToday} of {todos.rows.length} · {durationText(minutesToday)}</span>
			<a href={resolve('/tasks/new')}>+ new</a>
		{/snippet}
		<div class="list">
			<TaskTree todos={todos.rows} linkTo={(id) => resolve('/tasks') + `?item=${id}`} />
			{#if todos.ready && todos.rows.length === 0}
				<p class="empty">
					Nothing is planned for today. Type <span class="mono">/to-do</span> in the bar to add something.
				</p>
			{/if}
		</div>
		{#if lists.rows[0]}
			{@const n = lists.rows[0]}
			<p class="lists">
				<a href={resolve('/tasks/grocery')}>Grocery</a>
				{n.grocery} to get ·
				<a href={resolve('/tasks/buy')}>To buy</a>
				{n.buy} ·
				<a href={resolve('/tasks/projects')}>Projects</a>
				{n.projects} active ·
				<a href={resolve('/tasks/checklists')}>Checklists</a>
				{n.checklists}
			</p>
		{/if}
		{#if habits.length}
			<div class="habits">
				<a class="label mono" href={resolve('/trackers/habits')}>
					HABITS · {habitsDone} of {habits.length}
				</a>
				{#each habits as h (h.id)}
					{@const done = h.today === 'done'}
					<button
						type="button"
						class="habit"
						class:done
						aria-pressed={done}
						onclick={() => actions.setHabitDay(h.id, today, done ? 'open' : 'done')}
					>
						{#if done}
							<svg
								aria-hidden="true"
								width="12"
								height="12"
								viewBox="0 0 12 12"
								fill="none"
								stroke="currentColor"
								stroke-width="2"
								stroke-linecap="round"
								stroke-linejoin="round"
							>
								<path d="M2 6.5l2.5 2.5L10 3.5" />
							</svg>
						{/if}
						{h.title}<span class="mono streak">{h.streakShort}</span>
					</button>
				{/each}
			</div>
		{/if}
		<div class="foot">
			<DoneChart counts={doneCounts} />
			<span>
				{doneWeek} done in the last 7 days{#if planned.rows[0]}, of {Math.max(
						planned.rows[0].n,
						doneWeek
					)} planned{/if}.
			</span>
		</div>
	</Panel>

	<Panel area="calendar" title="calendar / today" id="calendar">
		{#snippet meta()}
			<span>{durationText(dayPlan.freeMin)} free</span>
			<a href={resolve('/calendar')}>week</a>
		{/snippet}
		<div class="pad">
			<div
				class="load"
				role="img"
				aria-label={`Today from 08:00 to 19:00: ${durationText(dayPlan.eventMin)} of events, ${durationText(dayPlan.taskMin)} of to-do blocks, ${durationText(dayPlan.freeMin)} free`}
			>
				<span class="ev" style:flex-grow={dayPlan.eventMin}></span>
				<span class="tk" style:flex-grow={dayPlan.taskMin}></span>
				<span class="fr" style:flex-grow={dayPlan.freeMin}></span>
			</div>
			<div class="plan">
				{#each allDay as e (e.id)}
					<div class="block event">
						<span class="time mono">all day</span><span>{e.title}</span>
					</div>
				{/each}
				{#each dayPlan.blocks as b (b.type + b.start + b.title)}
					<div class="block {b.type}">
						<span class="time mono">{fromMinutes(b.start)}</span><span>{b.title}</span>
					</div>
				{:else}
					{#if events.ready && allDay.length === 0}<p class="empty">
							Nothing is on the calendar today.
						</p>{/if}
				{/each}
			</div>
		</div>
	</Panel>
</div>

<div class="row">
	<Panel area="journal" title="journal / today" id="journal">
		{#snippet meta()}
			<span>{written.rows[0]?.n ?? 0} of 7 days</span>
			<a href={resolve('/journal')}>open</a>
		{/snippet}
		<div class="journal">
			<label for="journal-entry" class="serif">How was today?</label>
			<textarea
				id="journal-entry"
				class="serif"
				rows="5"
				placeholder="Write when the day is done"
				value={draft}
				oninput={onJournalInput}
				onblur={onJournalBlur}></textarea>
			{#if before.rows[0]}
				{@const b = before.rows[0]}
				<p class="serif before">
					{b.day === addDays(today, -1) ? 'Yesterday' : weekdayName(b.day)}: {b.body.split(
						'\n\n'
					)[0]}
				</p>
			{/if}
		</div>
	</Panel>

	<Panel area="notes" title="notes / recent" id="notes">
		{#snippet meta()}
			<span>{counts.rows[0]?.notes ?? 0}</span>
			<a href={resolve('/notes/new')}>+ new</a>
		{/snippet}
		<div class="notes">
			{#each notes.rows as n (n.id)}
				<a href={itemHref({ kind: 'note', id: n.id })}>
					<span class="top">
						<strong>{n.title}</strong><span class="mono when">
							{ago(n.updated_at, clock.now, shortOf)}
						</span>
					</span>
					<span class="mono tags">
						{tagLine(n.tags)}
					</span>
				</a>
			{:else}
				{#if notes.ready}<p class="empty">
						No notes yet. Type <span class="mono">/note</span> in the bar.
					</p>{/if}
			{/each}
		</div>
	</Panel>

	<Panel area="tags" title={lensTag ? `tag / #${lensTag}` : 'tag'} id="lens">
		{#snippet meta()}
			<span>
				{tagItems.rows.length}
				{tagItems.rows.length === 1 ? 'item' : 'items'} · {lensGroups.length}
				{lensGroups.length === 1 ? 'area' : 'areas'}
			</span>
		{/snippet}
		<div class="lens">
			{#each lensGroups as g (g.kind)}
				{@const area = areaById(kindOf(g.kind).area)}
				<div class="group" data-area={area.id}>
					<div class="group-head mono">
						<span class="square" aria-hidden="true"></span>{area.label.toUpperCase()} · {g.items
							.length}
					</div>
					{#each g.items.slice(0, 3) as it (it.id)}
						<a class="item" class:serif={g.kind === 'journal'} href={itemHref(it)}>
							{g.kind === 'journal' && it.day ? `${shortDay(it.day)}: ` : ''}{it.title ||
								it.body.split('\n')[0]}
						</a>
					{/each}
					{#if g.items.length > 3}<div class="item more">and {g.items.length - 3} more</div>{/if}
				</div>
			{:else}
				{#if tagItems.ready}<p class="empty">
						Nothing has a tag yet. Add one with <span class="mono">#name</span> when you add something.
					</p>{/if}
			{/each}
			<div class="later"><strong>Later:</strong> summarise a tag, or ask it a question.</div>
		</div>
	</Panel>
</div>

<div class="row">
	<Panel area="saved" title="media / next up" id="saved">
		{#snippet meta()}
			<span>
				{savedCounts.rows[0]?.total ?? 0} saved · {savedCounts.rows[0]?.waiting ?? 0} not started
			</span>
		{/snippet}
		<div class="saved">
			{#each saved.rows as s (s.id)}
				<a class="card" href={itemHref({ kind: 'saved', id: s.id })}>
					<span class="thumb mono">
						{s.media_kind.toUpperCase()}{#if s.length_text}<span>{s.length_text}</span>{/if}
					</span>
					<div class="body">
						<strong>{s.title}</strong>
						<span class="mono tags">
							{tagLine(s.tags)}
						</span>
						<span class="mono status {s.status}">{statusText[s.status]}</span>
					</div>
				</a>
			{:else}
				{#if saved.ready}<p class="empty">
						Nothing is waiting. Save a link with <span class="mono">/save</span> in the bar.
					</p>{/if}
			{/each}
		</div>
		<div class="foot between">
			<span>The ones you started come first, then the newest.</span>
			<a href={resolve('/media')}>Open Media</a>
		</div>
	</Panel>
</div>

<style>
	.stat {
		padding: 6px 10px;
		border-radius: var(--radius-s);
		background: var(--a-tint);
		color: var(--a-dark);
		font-size: 13px;
	}

	.row {
		display: flex;
		flex-wrap: wrap;
		gap: var(--gap);
		margin-top: var(--gap);
	}
	.row > :global(.panel) {
		flex: 1 1 300px;
	}
	.row.first > :global(.panel:first-child) {
		flex: 1.4 1 440px;
	}
	.row.first > :global(.panel:last-child) {
		flex: 1 1 320px;
	}

	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
	.list :global(.row:first-child) {
		border-top: 0;
	}

	.habits {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 8px;
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
	}
	.habits .label {
		margin-right: 4px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--tasks-dark);
	}
	.habit {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 32px;
		padding: 0 10px;
		border: 1px solid var(--tasks);
		border-radius: var(--radius-s);
		background: var(--panel);
		color: var(--ink);
		font-size: 13px;
	}
	.habit.done {
		background: var(--tasks);
		color: #fff;
	}
	.habit .streak {
		font-size: 11px;
		color: var(--ink-2);
	}
	.habit.done .streak {
		color: #fff;
	}

	.foot {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 12px 20px;
		padding: 12px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
	}
	.foot.between {
		justify-content: space-between;
	}
	.foot a {
		color: var(--saved-dark);
		font-weight: 600;
	}

	.pad {
		padding: 12px 14px;
	}
	.load {
		display: flex;
		gap: 3px;
		height: 12px;
	}
	.load span {
		flex: 0 1 0px;
		border-radius: 3px;
	}
	.load .ev {
		background: var(--calendar);
	}
	.load .tk {
		background: var(--tasks);
	}
	.load .fr {
		border: 1px dashed var(--hollow);
	}
	.plan {
		display: flex;
		flex-direction: column;
		gap: 2px;
		margin-top: 10px;
	}
	.block {
		display: flex;
		gap: 12px;
		padding: 5px 8px;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
	}
	.block .time {
		flex: 0 0 48px;
		padding-top: 2px;
		font-size: 12px;
		color: var(--muted);
	}
	.block.task {
		background: var(--tasks-tint);
		color: var(--tasks-dark);
		font-weight: 600;
	}
	.block.task .time {
		color: inherit;
		font-weight: 400;
	}
	.block.free {
		border: 1px dashed var(--dash);
		color: var(--muted);
	}

	.journal {
		padding: 16px;
	}
	.journal label {
		display: block;
		font-size: 22px;
		line-height: 1.3;
	}
	.journal textarea {
		display: block;
		width: 100%;
		margin-top: 12px;
		padding: 10px 12px;
		border: 1px solid #e5c4ae;
		border-radius: var(--radius-s);
		background: var(--journal-wash);
		font-size: 16px;
		line-height: 1.5;
		resize: vertical;
	}
	.before {
		margin-top: 14px;
		font-style: italic;
		font-size: 15px;
		line-height: 1.5;
		color: var(--ink-2);
	}

	.notes {
		padding: 0 14px;
	}
	.notes a {
		display: block;
		padding: 11px 0;
		border-top: 1px solid var(--line-3);
		color: var(--ink);
		text-decoration: none;
	}
	.notes a:first-child {
		border-top: 0;
	}
	.notes .top {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}
	.notes strong {
		font-weight: 600;
	}
	.when {
		font-size: 12px;
		color: var(--muted);
	}
	.tags {
		display: block;
		margin-top: 2px;
		font-size: 12px;
		color: var(--tags-mid);
	}

	.lens {
		padding: 12px 14px 14px;
	}
	.group + .group {
		margin-top: 10px;
		padding-top: 10px;
		border-top: 1px solid var(--line-3);
	}
	.group-head {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--a-dark);
	}
	.group-head .square {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--a);
	}
	.item {
		display: block;
		padding: 3px 0 0 16px;
		color: var(--ink);
		text-decoration: none;
	}
	.item:hover {
		text-decoration: underline;
	}
	.item.serif {
		font-style: italic;
		font-size: 15px;
	}
	.item.more {
		color: var(--muted);
	}
	.later {
		margin-top: 12px;
		padding: 10px 12px;
		border: 1px dashed var(--tags-dash);
		border-radius: var(--radius-s);
		color: var(--tags-dark);
	}

	.saved {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		padding: 14px;
	}
	.card {
		color: var(--ink);
		text-decoration: none;
		flex: 1 1 280px;
		min-width: 0;
		display: flex;
		gap: 12px;
		padding: 10px;
		border: 1px solid var(--line-2);
		border-radius: var(--radius);
	}
	.thumb {
		flex: 0 0 76px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6px;
		min-height: 76px;
		border-radius: var(--radius-xs);
		background: var(--saved-tint);
		color: var(--saved-dark);
		font-size: 11px;
		letter-spacing: 0.08em;
	}
	.thumb span {
		padding: 1px 6px;
		border-radius: 4px;
		background: var(--panel);
		letter-spacing: 0;
	}
	.card .body {
		min-width: 0;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 4px;
	}
	.card strong {
		font-weight: 600;
		line-height: 1.3;
	}
	.status {
		margin-top: auto;
		padding: 2px 8px;
		border: 1px dashed var(--muted);
		border-radius: var(--radius-xs);
		font-size: 12px;
		color: var(--ink-2);
	}
	.status.going {
		border: 1px solid transparent;
		background: var(--saved-tint);
		color: var(--saved-dark);
	}
	.lists {
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
		font-size: 13px;
	}
</style>
