<script lang="ts">
	// Habits: the tracker, today's habits, and the selected habit.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import Check from '#lib/components/Check.svelte';
	import HabitGrid from '#lib/components/HabitGrid.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PlusIcon from '#lib/components/PlusIcon.svelte';
	import RepeatPicker from '#lib/components/RepeatPicker.svelte';
	import ShareLabel from '#lib/components/ShareLabel.svelte';
	import AreaViews from '#lib/components/AreaViews.svelte';
	import { habitView, shareDone, windowStates } from '#lib/data/habit-view.js';
	import {
		HABIT_DAYS_SQL,
		recordsByHabit,
		repeatText,
		tally,
		type HabitDayRow
	} from '#lib/data/habits.js';
	import { HABITS_SQL, TODO_TABLES, type TodoRow } from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import {
		addDays,
		clockTime,
		dateText,
		durationText,
		fromMinutes,
		isoWeekday,
		mondayOf
	} from '#lib/utils/dates.js';

	const today = $derived(clock.today);
	const from = $derived(addDays(mondayOf(today), -28));

	const habitRows = liveQuery<TodoRow>(HABITS_SQL, () => [], TODO_TABLES);
	const habitDays = liveQuery<HabitDayRow>(HABIT_DAYS_SQL, () => [addDays(today, -400)], [
		'habit_days'
	]);

	const habits = $derived.by(() => {
		const records = recordsByHabit(habitDays.rows);
		return habitRows.rows.map((r) => habitView(r, records.get(r.id), today));
	});
	const due = $derived(habits.filter((h) => h.dueToday));
	const notDue = $derived(habits.filter((h) => !h.dueToday));
	const doneCount = $derived(due.filter((h) => h.today === 'done').length);

	const week = $derived.by(() => {
		let done = 0;
		let dueDays = 0;
		for (const h of habits) {
			const t = tally(windowStates(h, addDays(today, -6), today).map((s) => s.state));
			done += t.done;
			dueDays += t.due;
		}
		return { done, due: dueDays };
	});

	const pickedId = $derived(page.url.searchParams.get('habit'));
	const selected = $derived(
		habits.find((h) => h.id === pickedId) ??
			due.find((h) => h.today === 'open') ??
			habits[0] ??
			null
	);
	const hrefFor = (id: string) => resolve('/trackers/habits') + `?habit=${id}`;

	const doneAt = (id: string) =>
		habitDays.rows.find((r) => r.item_id === id && r.day === today && r.state === 'done')?.at;

	// ---- the selected habit ----
	const LETTERS = ['M', 'T', 'W', 'T', 'F', 'S', 'S'];
	const byWeekday = $derived.by(() => {
		if (!selected) return [];
		const done = [0, 0, 0, 0, 0, 0, 0];
		const missed = [0, 0, 0, 0, 0, 0, 0];
		for (const s of selected.states) {
			const i = isoWeekday(s.day) - 1;
			if (s.state === 'done') done[i]++;
			else if (s.state === 'missed') missed[i]++;
		}
		return LETTERS.map((letter, i) => {
			const total = done[i] + missed[i];
			return {
				letter,
				label: total ? `${done[i]}/${total}` : '',
				height: total ? Math.round((done[i] / total) * 46) + 4 : 0,
				today: i === isoWeekday(today) - 1
			};
		});
	});
	const fiveWeeks = $derived(
		selected ? shareDone(windowStates(selected, from, today).map((s) => s.state)) : ''
	);
	const usualTime = $derived.by(() => {
		if (!selected) return null;
		const mins = habitDays.rows
			.filter((r) => r.item_id === selected.id && r.state === 'done')
			.map((r) => {
				const d = new Date(r.at);
				return d.getHours() * 60 + d.getMinutes();
			})
			.sort((a, b) => a - b);
		return mins.length >= 5 ? fromMinutes(mins[Math.floor(mins.length / 2)]) : null;
	});
	const unitLabel = $derived(
		selected
			? { day: 'days in a row', week: 'weeks in a row', time: 'times in a row' }[selected.unit]
			: ''
	);

	/** Another repeat rule for the habit that is open, from today on. */
	function setRule(rule: string) {
		if (selected) void actions.changeRepeat(selected.id, rule, today);
	}

	function saveTitle(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (selected && value && value !== selected.title)
			void actions.updateItem(selected.id, { title: value });
	}
	async function stop() {
		if (!selected) return;
		if (
			!confirm(
				`Stop the habit "${selected.title}"? Its history is kept, but it leaves the tracker.`
			)
		)
			return;
		await actions.deleteItem(selected.id);
		await goto(resolve('/trackers/habits'), { reset: false });
	}
</script>

<svelte:head><title>Habits · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={`${habits.length} habits · ${due.length} due today · ${doneCount} done`}
	title="Habits"
>
	<a class="btn" data-area="trackers" href={resolve('/tasks/new') + '?repeat=daily'}>
		<PlusIcon />
		New habit
	</a>
	<AreaViews area="trackers" current="habits" />
</PageHeader>

<Bar home="todo" />

<div class="stack" data-area="trackers" data-sveltekit-reset="false">
	<Panel area="trackers" title="habits / 5 weeks">
		{#snippet meta()}<span>{week.done} of {week.due} in the last 7 days</span>{/snippet}
		{#if habits.length}
			<HabitGrid {habits} {from} {today} selectedId={selected?.id ?? null} {hrefFor} />
		{:else if habitRows.ready}
			<p class="empty">
				No habits yet. A habit is a to-do that repeats. Type <span class="mono">
					/to-do stretch 10m every day
				</span> in the bar.
			</p>
		{/if}
	</Panel>

	<div class="cols">
		<div class="col main">
			<Panel area="trackers" title="habits / today">
				{#snippet meta()}<span>{doneCount} of {due.length}</span>{/snippet}
				{#each due as h (h.id)}
					{@const done = h.today === 'done'}
					{@const at = doneAt(h.id)}
					<div class="row" class:done class:selected={h.id === selected?.id}>
						<Check
							checked={done}
							label={`Done today: ${h.title}`}
							onchange={(c) => actions.setHabitDay(h.id, today, c ? 'done' : 'open')}
						/>
						<a class="title" href={hrefFor(h.id)}>
							{h.title}{#if h.today === 'skipped'}<span class="skipped mono">
									skipped today
								</span>{/if}
						</a>
						<span class="tags mono">{h.tags.map((t) => '#' + t).join(' ')}</span>
						<span class="est mono">{h.durationMin ? durationText(h.durationMin) : ''}</span>
						<span class="streak mono">{h.streakText}</span>
						<span class="slot mono" class:placed={!done && h.time !== null}>
							{done && at ? `done ${clockTime(at)}` : (h.time ?? 'no time')}
						</span>
					</div>
				{:else}
					{#if habitRows.ready}<p class="empty">No habit is due today.</p>{/if}
				{/each}
				{#if notDue.length}
					<div class="foot">
						Not due today: {notDue.map((h) => `${h.title} (${repeatText(h.repeat)})`).join(', ')}.
					</div>
				{/if}
			</Panel>

			<div class="strip">
				<span>
					A habit is a to-do that repeats. Add one with <span class="mono">
						/to-do stretch 10m every day
					</span> in the bar.
				</span>
			</div>
		</div>

		{#if selected}
			<div class="col side">
				<Panel area="trackers" title="habit / selected">
					{#snippet meta()}<span>
							{selected.dueToday ? 'due today' : 'not due today'}
						</span>{/snippet}
					<div class="detail">
						{#key selected.id}
							<label class="sr-only" for="h-title">Name of the habit</label>
							<input
								id="h-title"
								class="h-title serif"
								type="text"
								value={selected.title}
								onblur={saveTitle}
								onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
							/>
						{/key}

						<div class="tiles">
							<div>
								<div class="num serif">{selected.streak}</div>
								<div class="cap mono">{unitLabel}</div>
							</div>
							<div>
								<div class="num serif">{fiveWeeks}</div>
								<div class="cap mono">done in 5 weeks</div>
							</div>
							<div>
								<div class="num serif">{selected.longest}</div>
								<div class="cap mono">longest run</div>
							</div>
						</div>

						<div class="fields">
							<div class="mid">
								<span class="name mono">REPEATS</span>
								{#key selected.id}
									<RepeatPicker repeat={selected.repeat} onchange={setRule} />
								{/key}
							</div>
							{#if selected.changed}<div>
									<span class="name mono"></span><span class="since">
										{repeatText(selected.repeat).replace(/^./, (c) => c.toUpperCase())} since
										{dateText(selected.changed)}. The days before keep the rule they had.
									</span>
								</div>{/if}
							{#if selected.time}<div>
									<span class="name mono">TIME</span><span>{selected.time}</span>
								</div>{/if}
							{#if usualTime}<div>
									<span class="name mono">USUAL TIME</span><span>
										{usualTime}, from the times you tick it
									</span>
								</div>{/if}
							{#if selected.tags.length}<div>
									<span class="name mono">TAGS</span><span class="mono tags">
										{selected.tags.map((t) => '#' + t).join(' ')}
									</span>
								</div>{/if}
							<div class="mid">
								<span class="name mono">SHARED</span><ShareLabel
									itemId={selected.id}
									title={selected.title}
								/>
							</div>
						</div>

						<div class="sub mono">BY WEEKDAY</div>
						<div
							class="bars"
							role="img"
							aria-label={`Done by weekday, Monday to Sunday: ${byWeekday.map((b) => b.label || 'not due').join(', ')}`}
						>
							{#each byWeekday as b, i (i)}<span style:height="{b.height}px" class:weekend={i > 4}
								></span>{/each}
						</div>
						<div class="bar-labels mono" aria-hidden="true">
							{#each byWeekday as b, i (i)}<span>
									<span class:today={b.today}>{b.letter}</span><span>{b.label}</span>
								</span>{/each}
						</div>

						<div class="buttons">
							{#if selected.dueToday}
								{#if selected.today === 'done'}
									<button
										type="button"
										class="btn"
										onclick={() => actions.setHabitDay(selected.id, today, 'open')}
									>
										Take back today's tick
									</button>
								{:else}
									<button
										type="button"
										class="btn solid"
										onclick={() => actions.setHabitDay(selected.id, today, 'done')}
									>
										Mark done
									</button>
									{#if selected.today === 'skipped'}
										<button
											type="button"
											class="btn"
											onclick={() => actions.setHabitDay(selected.id, today, 'open')}
										>
											Do not skip
										</button>
									{:else}
										<button
											type="button"
											class="btn"
											onclick={() => actions.setHabitDay(selected.id, today, 'skipped')}
										>
											Skip today
										</button>
									{/if}
								{/if}
							{/if}
							<button type="button" class="btn quiet" onclick={stop}>Stop this habit</button>
						</div>
						<div class="later">
							<strong>Later:</strong> suggest a better time for the days you miss.
						</div>
					</div>
				</Panel>
			</div>
		{/if}
	</div>
</div>

<style>
	.stack {
		/* The tick boxes follow the area they are in. */
		--check: var(--trackers);
		display: flex;
		flex-direction: column;
		gap: var(--gap);
		margin-top: var(--gap);
	}
	/* The stack already puts the space above the columns. */
	.cols {
		margin-top: 0;
	}
	.main {
		flex: 1.4 1 480px;
	}
	.side {
		flex: 1 1 360px;
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}

	.row {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 52px;
		padding: 6px 14px;
		border-top: 1px solid var(--line-3);
	}
	.row:first-of-type {
		border-top: 0;
	}
	.row.selected {
		background: var(--trackers-wash);
	}
	.row.done {
		color: var(--muted);
	}
	.row .title {
		flex: 1;
		min-width: 0;
		color: inherit;
		text-decoration: none;
	}
	.row.selected .title {
		font-weight: 600;
	}
	.skipped {
		margin-left: 8px;
		font-size: 12px;
		color: var(--muted);
	}
	.tags {
		font-size: 12px;
		color: var(--tags-mid);
	}
	.est {
		flex: 0 0 40px;
		text-align: right;
		font-size: 12px;
		color: var(--muted);
	}
	.row .streak {
		flex: 0 0 62px;
		text-align: right;
		font-size: 12px;
		color: var(--trackers-dark);
	}
	.slot {
		flex: 0 0 84px;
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
	.done .slot {
		border-color: transparent;
	}
	.foot {
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
		font-size: 13px;
	}
	.strip {
		padding: 12px 14px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}
	.strip .mono {
		font-size: 12px;
	}

	.detail {
		padding: 16px;
	}
	.h-title {
		display: block;
		width: 100%;
		min-height: 40px;
		padding: 0 0 2px;
		border: 0;
		border-bottom: 1px solid transparent;
		border-radius: 0;
		background: transparent;
		font-size: 24px;
		line-height: 1.25;
		font-weight: 600;
	}
	.h-title:hover,
	.h-title:focus {
		border-bottom-color: var(--trackers);
	}
	.tiles {
		display: flex;
		gap: 8px;
		margin-top: 14px;
	}
	.tiles > div {
		flex: 1;
		min-width: 0;
		padding: 8px 10px;
		border: 1px solid var(--line-2);
		border-radius: var(--radius-s);
	}
	.num {
		font-size: 28px;
		line-height: 1.1;
		font-weight: 600;
	}
	.cap {
		margin-top: 2px;
		font-size: 11px;
		color: var(--muted);
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 14px;
	}
	.fields > div {
		display: flex;
		gap: 12px;
	}
	.fields > .mid {
		align-items: center;
	}
	.mid .name {
		padding-top: 0;
	}
	.name {
		flex: 0 0 82px;
		padding-top: 3px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.since {
		font-size: 13px;
		color: var(--muted);
	}
	.sub {
		margin-top: 16px;
		padding-top: 12px;
		border-top: 1px solid var(--line-3);
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.bars {
		display: flex;
		align-items: flex-end;
		gap: 6px;
		height: 50px;
		margin-top: 10px;
	}
	.bars span {
		flex: 1;
		border-radius: 3px;
		background: var(--trackers);
	}
	.bars span.weekend {
		background: var(--trackers-soft);
	}
	.bar-labels {
		display: flex;
		gap: 6px;
		margin-top: 6px;
		font-size: 11px;
		color: var(--muted);
		text-align: center;
	}
	.bar-labels > span {
		flex: 1;
		display: flex;
		flex-direction: column;
	}
	.bar-labels .today {
		color: var(--ink);
		font-weight: 600;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 16px;
	}
	.later {
		margin-top: 14px;
		padding: 10px 12px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-s);
		color: var(--ink-2);
	}
	@media (max-width: 560px) {
		.tags,
		.est {
			display: none;
		}
	}
</style>
