<script lang="ts">
	// Projects: each one with its goal, its progress, its sections and its next to-do.
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import Check from '#lib/components/Check.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import TaskViews from '#lib/components/TaskViews.svelte';
	import {
		PROJECTS_SQL,
		PROJECT_TABLES,
		SECTIONS_SQL,
		nextByProject,
		projectState,
		sectionsLine,
		type ProjectRow,
		type SectionRow
	} from '#lib/data/projects.js';
	import { splitWords } from '#lib/data/refs.js';
	import { PROJECTS_OPEN_SQL, TODO_TABLES, type TodoRow } from '#lib/data/tasks.js';
	import { stepCount } from '#lib/data/tree.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { addDays, dateText, shortDay } from '#lib/utils/dates.js';

	const today = $derived(clock.today);
	const projects = liveQuery<ProjectRow>(PROJECTS_SQL, () => [], PROJECT_TABLES);
	const sections = liveQuery<SectionRow>(SECTIONS_SQL, () => [], PROJECT_TABLES);
	const open = liveQuery<TodoRow>(PROJECTS_OPEN_SQL, () => [], TODO_TABLES);

	type Show = 'active' | 'someday' | 'done';
	const SHOWS: { id: Show; label: string }[] = [
		{ id: 'active', label: 'Active' },
		{ id: 'someday', label: 'Someday' },
		{ id: 'done', label: 'Done' }
	];
	const asked = $derived(page.url.searchParams.get('show'));
	const show = $derived<Show>(asked === 'someday' || asked === 'done' ? asked : 'active');
	const count = (s: Show) => projects.rows.filter((p) => projectState(p) === s).length;
	const shown = $derived(projects.rows.filter((p) => projectState(p) === show));
	const active = $derived(projects.rows.filter((p) => projectState(p) === 'active'));

	const next = $derived(nextByProject(open.rows));
	const sectionsOf = (id: string) => sections.rows.filter((s) => s.project_id === id);
	const openCount = $derived(active.reduce((n, p) => n + p.todos - p.todos_done, 0));
	const dated = $derived(active.filter((p) => p.due_day).length);

	// The to-dos of active projects that have a day in the next week.
	const week = $derived.by(() => {
		const ids = new Set(active.map((p) => p.id));
		const last = addDays(today, 6);
		return open.rows
			.filter((t) => t.due_day && t.due_day <= last && t.project_id && ids.has(t.project_id))
			.sort((a, b) =>
				(a.due_day! + (a.due_time ?? '99')).localeCompare(b.due_day! + (b.due_time ?? '99'))
			);
	});

	const hrefFor = (id: string) => resolve('/tasks/projects/[id]', { id });
	const todoHref = (t: TodoRow) => hrefFor(t.project_id!) + `?item=${t.id}`;
	const showHref = (s: Show) => resolve('/tasks/projects') + (s === 'active' ? '' : `?show=${s}`);
	/** "10:00", "Wed", "Wed 14:00" or "no day". */
	const whenText = (t: TodoRow) => {
		if (!t.due_day) return 'no day';
		if (t.due_day <= today) return t.due_time ?? 'today';
		return shortDay(t.due_day).split(' ')[0] + (t.due_time ? ` ${t.due_time}` : '');
	};
	const percent = (p: ProjectRow) => (p.todos ? Math.round((p.todos_done / p.todos) * 100) : 0);
</script>

<PageHeader
	kicker={`${active.length} active · ${openCount} open to-dos · ${dated} with a date`}
	title="Projects"
>
	<a class="btn" data-area="tasks" href={resolve('/tasks/projects/new')}>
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
		New project
	</a>
	<TaskViews current="projects" />
</PageHeader>

<Bar home="todo" />

<nav class="shows" aria-label="Which projects" data-area="tasks">
	{#each SHOWS as s (s.id)}
		<a
			class="btn small"
			class:solid={s.id === show}
			class:quiet={s.id !== show}
			href={showHref(s.id)}
			aria-current={s.id === show ? 'true' : undefined}
		>
			{s.label}
			{count(s.id)}
		</a>
	{/each}
</nav>

<div class="cols" data-sveltekit-reset="false">
	<div class="col main">
		{#each shown as p (p.id)}
			{@const n = next.get(p.id)}
			{@const secs = sectionsOf(p.id)}
			<article class="card" data-area="tasks">
				<div class="top">
					<div class="name">
						<h2 class="serif"><a href={hrefFor(p.id)}>{p.title}</a></h2>
						<span class="due mono" class:set={!!p.due_day}>
							{p.due_day ? `by ${dateText(p.due_day)}` : 'no date'}
						</span>
					</div>
					{#if p.body}<p class="goal">{p.body}</p>{/if}
					<div class="progress">
						<div class="track" role="img" aria-label={`${p.todos_done} of ${p.todos} to-dos done`}>
							<span style:width={`${percent(p)}%`}></span>
						</div>
						<span class="mono count">{p.todos_done} of {p.todos} to-dos done</span>
						{#if p.tags}
							<span class="mono tags">
								{#each splitWords(p.tags) as t (t)}<span>#{t}</span>{/each}
							</span>
						{/if}
					</div>
					{#if secs.length}<div class="mono sections">{sectionsLine(secs)}</div>{/if}
				</div>
				{#if n && show !== 'done'}
					<div class="next">
						<span class="k mono">NEXT</span>
						<Check
							checked={false}
							label={`Done: ${n.title}`}
							onchange={(c: boolean) => void actions.setDone(n.id, c)}
						/>
						<span class="what">
							<a href={todoHref(n)}>{n.title}</a>
							{#if stepCount(n)}<span class="mono steps">{stepCount(n)} steps</span>{/if}
						</span>
						<span class="slot mono" class:placed={!!n.due_day}>{whenText(n)}</span>
					</div>
				{/if}
			</article>
		{:else}
			{#if projects.ready}
				<div class="strip dashed">
					{#if show === 'active'}
						<span>
							No project yet. A project is a named list of to-dos, in sections you choose.
						</span>
						<a class="btn small" data-area="tasks" href={resolve('/tasks/projects/new')}>
							New project
						</a>
					{:else}
						<span>No project is {show === 'done' ? 'done' : 'put away for someday'}.</span>
					{/if}
				</div>
			{/if}
		{/each}
	</div>

	<div class="col side">
		<Panel area="tasks" title="projects / on your week">
			{#snippet meta()}<span>{week.length} {week.length === 1 ? 'to-do' : 'to-dos'}</span>{/snippet}
			{#each week as t (t.id)}
				<a class="row" href={todoHref(t)}>
					<span class="what">
						<span>{t.title}</span>
						<span class="of">{t.project}</span>
					</span>
					<span class="slot mono placed">{whenText(t)}</span>
				</a>
			{:else}
				{#if open.ready}<p class="empty">No project to-do has a day this week.</p>{/if}
			{/each}
			<p class="foot">
				A to-do in a project shows on Today and week once it has a day. The rest wait in the
				project.
			</p>
		</Panel>

		<div class="strip dashed how">
			<p>
				Add to a project from any screen with <span class="mono">+name</span> in the bar:
				<span class="mono">/to-do rent a car +lisbon-trip</span>
			</p>
			<p>A to-do that grows many steps can become a project. Its steps become the to-dos.</p>
		</div>
	</div>
</div>

<style>
	.shows {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: var(--gap);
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
	.card {
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--panel);
		overflow: hidden;
	}
	.top {
		padding: 16px 18px 14px;
	}
	.name {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 6px 16px;
	}
	h2 {
		font-size: 24px;
		line-height: 1.25;
		font-weight: 600;
	}
	h2 a {
		color: var(--ink);
		text-decoration: none;
	}
	h2 a:hover {
		text-decoration: underline;
	}
	.due {
		padding: 3px 8px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-xs);
		font-size: 12px;
		color: var(--muted);
	}
	.due.set {
		border: 1px solid transparent;
		background: var(--calendar-tint);
		color: var(--calendar-dark);
	}
	.goal {
		margin-top: 4px;
		color: var(--ink-2);
	}
	.progress {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 14px;
		margin-top: 14px;
	}
	.track {
		flex: 1 1 160px;
		max-width: 280px;
		height: 8px;
		border-radius: 3px;
		background: var(--line-2);
		overflow: hidden;
	}
	.track span {
		display: block;
		height: 8px;
		background: var(--tasks);
	}
	.count {
		font-size: 12px;
		color: var(--tasks-dark);
	}
	.tags {
		display: inline-flex;
		gap: 8px;
		margin-left: auto;
		font-size: 12px;
		color: var(--tags-mid);
	}
	.sections {
		margin-top: 8px;
		font-size: 12px;
		color: var(--muted);
	}
	.next {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 48px;
		padding: 0 14px 0 18px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
	}
	.k {
		flex: 0 0 34px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.what a {
		color: inherit;
		text-decoration: none;
	}
	.what a:hover {
		text-decoration: underline;
	}
	.steps {
		margin-left: 6px;
		font-size: 12px;
		color: var(--muted);
	}
	.slot {
		flex: 0 0 82px;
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
	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 54px;
		padding: 4px 14px;
		border-top: 1px solid var(--line-3);
		color: inherit;
		text-decoration: none;
	}
	.row:first-of-type {
		border-top: 0;
	}
	.row .what span {
		display: block;
	}
	.of {
		font-size: 12px;
		color: var(--muted);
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
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}
	.how {
		display: block;
	}
	.how p + p {
		margin-top: 8px;
	}
	.how .mono {
		font-size: 12px;
		color: var(--ink);
	}
</style>
