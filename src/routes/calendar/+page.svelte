<script lang="ts">
	// Calendar, Plan mode: a week of events and the times given to to-dos.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import EventDetail from '#lib/components/EventDetail.svelte';
	import ModeSwitch from '#lib/components/ModeSwitch.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import {
		PLAN_EVENTS_SQL,
		PLAN_TABLES,
		PLAN_TODOS_SQL,
		buildPlan,
		type PlanEventRow,
		type PlanTodoRow
	} from '#lib/data/calendar.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import {
		addDays,
		dayOfMonth,
		durationText,
		fromMinutes,
		mondayOf,
		monthShort,
		shortDay,
		weekNumber,
		type Day
	} from '#lib/utils/dates.js';

	const FIRST_HOUR = 7;
	const LAST_HOUR = 22;
	const HOUR_PX = 40;
	// Free time is counted inside this part of the day.
	const WORK_MIN = (19 - 8) * 60;

	const today = $derived(clock.today);
	const picked = $derived(page.url.searchParams.get('week'));
	const monday = $derived<Day>(
		mondayOf(picked && /^\d{4}-\d{2}-\d{2}$/.test(picked) ? picked : today)
	);
	const days = $derived([0, 1, 2, 3, 4, 5, 6].map((i) => addDays(monday, i)));
	const sunday = $derived(days[6]);

	const events = liveQuery<PlanEventRow>(PLAN_EVENTS_SQL, () => [monday, sunday], PLAN_TABLES);
	const todos = liveQuery<PlanTodoRow>(PLAN_TODOS_SQL, () => [monday, sunday], PLAN_TABLES);
	const plan = $derived(buildPlan(days, events.rows, todos.rows));

	const hours = Array.from({ length: LAST_HOUR - FIRST_HOUR }, (_, i) => FIRST_HOUR + i);
	const top = (min: number) => Math.max(0, ((min - FIRST_HOUR * 60) / 60) * HOUR_PX);
	const nowTop = $derived.by(() => {
		const d = new Date(clock.now);
		const min = d.getHours() * 60 + d.getMinutes();
		return min >= FIRST_HOUR * 60 && min <= LAST_HOUR * 60 ? top(min) : null;
	});

	const loose = $derived(plan.flatMap((d) => d.loose));
	const allDay = $derived(plan.some((d) => d.allDay.length > 0));
	const freeOf = (d: { eventMin: number; taskMin: number }) =>
		Math.max(0, WORK_MIN - d.eventMin - d.taskMin);
	const freeAhead = $derived(
		plan.filter((d) => d.day >= today).reduce((sum, d) => sum + freeOf(d), 0)
	);

	const weekHref = (m: Day) => resolve('/calendar') + (m === mondayOf(today) ? '' : `?week=${m}`);
	// The event that is open beside the week. It is in the address, so the back button closes it.
	const eventId = $derived(page.url.searchParams.get('event'));
	const eventHref = (id: string) => resolve('/calendar') + `?week=${monday}&event=${id}`;
	// When the open event is moved to another week, the calendar follows it there.
	const closeEvent = (day: string | null) =>
		goto(weekHref(day && /^\d{4}-\d{2}-\d{2}$/.test(day) ? mondayOf(day) : monday), {
			reset: false
		});
	const isThisWeek = $derived(monday === mondayOf(today));
</script>

<svelte:head><title>Calendar · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={`plan · week ${weekNumber(monday)} · ${dayOfMonth(monday)} ${monthShort(monday)} to ${dayOfMonth(sunday)} ${monthShort(sunday)} · ${durationText(freeAhead)} free`}
	title="Calendar"
>
	<div class="weeks" role="group" aria-label="Week" data-area="calendar">
		<a class="btn small quiet" href={weekHref(addDays(monday, -7))} aria-label="Week before">←</a>
		<a
			class="btn small"
			class:solid={isThisWeek}
			class:quiet={!isThisWeek}
			href={weekHref(mondayOf(today))}
			aria-current={isThisWeek ? 'true' : undefined}
		>
			This week
		</a>
		<a class="btn small quiet" href={weekHref(addDays(monday, 7))} aria-label="Week after">→</a>
	</div>
</PageHeader>

<Bar home="event" />
<ModeSwitch mode="plan" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col main">
		<Panel area="calendar" title={`calendar / plan · week-${weekNumber(monday)}`}>
			{#snippet meta()}
				<span class="legend">
					<span><span class="sw event" aria-hidden="true"></span>event</span>
					<span><span class="sw task" aria-hidden="true"></span>to-do</span>
					<span><span class="sw done" aria-hidden="true"></span>done</span>
				</span>
			{/snippet}
			<div class="scroll-x">
				<div class="grid">
					<div class="head mono">
						<span class="gutter"></span>
						{#each plan as d (d.day)}
							<span class:today={d.day === today}>
								{shortDay(d.day)}{d.day === today ? ' · today' : ''}
							</span>
						{/each}
					</div>
					{#if allDay}
						<div class="allday">
							<span class="gutter mono">all day</span>
							{#each plan as d (d.day)}
								<span class="cell">
									{#each d.allDay as e (e.id)}<a
											class="block event still"
											class:on={e.id === eventId}
											href={eventHref(e.id)}
											data-sveltekit-noscroll
										>
											{e.title}
										</a>{/each}
								</span>
							{/each}
						</div>
					{/if}
					<div class="body" style:height="{hours.length * HOUR_PX}px" style:--hour="{HOUR_PX}px">
						<div class="gutter hours mono" aria-hidden="true">
							{#each hours as h (h)}<div>{h < 10 ? '0' + h : h}</div>{/each}
						</div>
						{#each plan as d (d.day)}
							<div class="daycol" class:today={d.day === today}>
								{#if d.day === today && nowTop !== null}<div
										class="now"
										style:top="{nowTop}px"
										aria-hidden="true"
									></div>{/if}
								{#each d.blocks as b (b.id)}
									{#if b.type === 'event'}
										<a
											class="block event"
											class:on={b.id === eventId}
											href={eventHref(b.id)}
											data-sveltekit-noscroll
											style:top="{top(b.start) + 1}px"
											style:height="{Math.max((b.length / 60) * HOUR_PX - 2, 20)}px"
											title="{fromMinutes(b.start)} {b.title}"
										>
											{b.title}
										</a>
									{:else}
										<a
											class="block {b.type}"
											href={resolve('/tasks') + `?item=${b.id}`}
											style:top="{top(b.start) + 1}px"
											style:height="{Math.max((b.length / 60) * HOUR_PX - 2, 20)}px"
											title="{fromMinutes(b.start)} {b.title}"
										>
											{b.title}
										</a>
									{/if}
								{/each}
							</div>
						{/each}
					</div>
				</div>
			</div>
		</Panel>
	</div>

	<div class="col side">
		{#if eventId}
			{#key eventId}
				<EventDetail id={eventId} onclose={closeEvent} ondeleted={() => closeEvent(null)} />
			{/key}
		{/if}
		<Panel area="tasks" title="tasks / no time">
			{#snippet meta()}<span>
					{loose.length} · {durationText(loose.reduce((s, t) => s + (t.duration_min ?? 0), 0))}
				</span>{/snippet}
			<div class="loose">
				{#each loose as t (t.id)}
					<div class="item">
						<a href={resolve(t.kind === 'buy' ? '/tasks/buy' : '/tasks') + `?item=${t.id}`}>
							{t.title}
						</a>
						<span class="sub mono">
							{t.kind === 'buy' ? 'to buy by ' : ''}{t.due_day === today
								? 'today'
								: shortDay(t.due_day)}{t.duration_min ? ' · ' + durationText(t.duration_min) : ''}
						</span>
						<!-- A thing to buy has a day and no hour, so it is not placed on the grid. -->
						<label class="place" hidden={t.kind === 'buy'}>
							<span class="mono">set a time</span>
							<input
								type="time"
								aria-label={`Time for ${t.title}`}
								onchange={(e) =>
									e.currentTarget.value &&
									actions.updateTodo(t.id, { due_time: e.currentTarget.value })}
							/>
						</label>
					</div>
				{:else}
					{#if todos.ready}<p class="empty">Every to-do this week has a time, or is done.</p>{/if}
				{/each}
				<p class="hint">A to-do with a time becomes a block on the calendar.</p>
			</div>
		</Panel>

		<Panel area="calendar" title="week / load">
			{#snippet meta()}<span>08:00 to 19:00</span>{/snippet}
			<div class="load mono">
				{#each plan as d (d.day)}
					<div class="row" class:today={d.day === today}>
						<span class="day">{shortDay(d.day).slice(0, 3)}</span>
						<span
							class="track"
							role="img"
							aria-label={`${shortDay(d.day)}: ${durationText(d.eventMin)} of events, ${durationText(d.taskMin)} of to-dos, ${durationText(freeOf(d))} free`}
						>
							<span class="ev" style:flex-grow={d.eventMin}></span>
							<span class="tk" style:flex-grow={d.taskMin}></span>
							<span class="fr" style:flex-grow={freeOf(d)}></span>
						</span>
						<span class="free">{durationText(freeOf(d))}</span>
					</div>
				{/each}
			</div>
		</Panel>
	</div>
</div>

<style>
	.weeks {
		display: flex;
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
		/* The week needs 640px. A narrower column would make it scroll sideways while the
		   side column sits next to it, so the side column moves below instead. */
		flex: 2.6 1 642px;
	}
	.side {
		flex: 1 1 260px;
	}
	.legend {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px 12px;
		color: var(--ink);
	}
	.legend > span {
		display: inline-flex;
		align-items: center;
		gap: 5px;
	}
	.sw {
		width: 10px;
		height: 10px;
		border-radius: 3px;
	}
	.sw.event {
		background: var(--calendar);
	}
	.sw.task {
		background: var(--tasks);
	}
	.sw.done {
		border: 1px solid var(--hollow);
		background: var(--panel);
	}

	.grid {
		min-width: 640px;
		padding: 0 12px 12px;
	}
	.head,
	.allday,
	.body {
		display: grid;
		grid-template-columns: 44px repeat(7, minmax(0, 1fr));
	}
	.head {
		padding: 10px 0;
		font-size: 12px;
		color: var(--muted);
	}
	.head span {
		padding: 0 8px;
	}
	.head .today {
		color: var(--calendar-dark);
		font-weight: 600;
	}
	.allday {
		padding-bottom: 6px;
	}
	.allday .gutter {
		font-size: 10px;
		color: var(--muted);
	}
	.allday .cell {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 0 4px;
	}
	.body {
		background-image: repeating-linear-gradient(
			to bottom,
			var(--line-3) 0,
			var(--line-3) 1px,
			transparent 1px,
			transparent var(--hour)
		);
	}
	.hours {
		font-size: 11px;
		color: var(--muted);
	}
	.hours div {
		height: var(--hour);
		padding: 4px 0 0 2px;
	}
	.daycol {
		position: relative;
		min-width: 0;
		border-left: 1px solid var(--line-3);
	}
	.daycol.today {
		background: var(--calendar-wash);
	}
	.now {
		position: absolute;
		left: 0;
		right: 0;
		height: 2px;
		background: var(--calendar);
	}
	.block {
		position: absolute;
		left: 4px;
		right: 4px;
		padding: 2px 6px;
		border: 1px solid transparent;
		border-radius: var(--radius-xs);
		font-size: 12px;
		line-height: 1.3;
		overflow: hidden;
		text-decoration: none;
	}
	.block.still {
		position: static;
	}
	.block.event {
		display: block;
		background: var(--calendar-tint);
		color: var(--calendar-dark);
	}
	.block.event:hover,
	.block.event.on {
		border-color: var(--calendar);
	}
	.block.event.on {
		font-weight: 600;
	}
	.block.task {
		background: var(--tasks-tint);
		color: var(--tasks-dark);
		font-weight: 600;
	}
	.block.done {
		border-color: var(--hollow);
		background: var(--panel);
		color: var(--muted);
		text-decoration: line-through;
	}

	.loose {
		padding: 4px 14px 14px;
	}
	.item {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 10px 0;
		border-bottom: 1px solid var(--line-3);
	}
	.item a {
		color: var(--ink);
		text-decoration: none;
	}
	.sub {
		font-size: 12px;
		color: var(--tasks-dark);
	}
	.place {
		display: flex;
		align-items: center;
		gap: 8px;
		margin-top: 4px;
		font-size: 12px;
		color: var(--muted);
	}
	.place input {
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		font-family: var(--sans);
		font-size: 14px;
		color: var(--ink);
	}
	.empty,
	.hint {
		padding-top: 10px;
		font-size: 13px;
		color: var(--ink-2);
	}

	.load {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px;
		font-size: 12px;
	}
	.load .row {
		display: flex;
		align-items: center;
		gap: 10px;
		color: var(--muted);
	}
	.load .row.today {
		color: var(--calendar-dark);
		font-weight: 600;
	}
	.day {
		flex: 0 0 30px;
	}
	.track {
		flex: 1;
		display: flex;
		gap: 2px;
		height: 10px;
	}
	.track span {
		flex: 0 1 0px;
		border-radius: 3px;
	}
	.ev {
		background: var(--calendar);
	}
	.tk {
		background: var(--tasks);
	}
	.fr {
		border: 1px dashed var(--hollow);
	}
	.free {
		flex: 0 0 56px;
		text-align: right;
		font-weight: 400;
		color: var(--ink-2);
	}
</style>
