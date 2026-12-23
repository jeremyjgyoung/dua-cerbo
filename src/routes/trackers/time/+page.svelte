<script lang="ts">
	// Time: the timer for one to-do (pomodoro blocks or a stopwatch), what was tracked today,
	// and how the tracked time compares with the estimates.
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import AreaViews from '#lib/components/AreaViews.svelte';
	import XIcon from '#lib/components/XIcon.svelte';
	import { likeContains } from '#lib/data/search.js';
	import {
		ONE_SQL,
		OPEN_TODOS_FIND_SQL,
		TODO_TABLES,
		type TodoChoice,
		type TodoRow
	} from '#lib/data/tasks.js';
	import {
		ESTIMATES_SQL,
		SESSIONS_BETWEEN_SQL,
		TIME_TABLES,
		daySessionsParams,
		type EstimateRow,
		type SessionRow
	} from '#lib/data/time.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { BLOCKS, clockText, phaseText, wholeMin, type TimerMode } from '#lib/timer/core.js';
	import { timer } from '#lib/timer/timer.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { clockTime, dateText, dayRange, durationText, mondayOf } from '#lib/utils/dates.js';

	const today = $derived(clock.today);
	const c = $derived(timer.cursor);
	const stopwatch = $derived(c?.mode === 'stopwatch');
	const onBreak = $derived(c?.mode === 'pomodoro' && c.phase === 'break');

	// To-dos to choose from when no timer is set: any open one, found by a few letters of its
	// name. Without letters, the ones with the nearest day come first.
	let find = $state('');
	const choices = liveQuery<TodoChoice>(
		OPEN_TODOS_FIND_SQL,
		() => [likeContains(find.trim())],
		TODO_TABLES
	);
	/** Every open to-do, for time that is on none yet. */
	const allChoices = liveQuery<TodoChoice>(OPEN_TODOS_FIND_SQL, () => ['%'], TODO_TABLES);
	let pickedId = $state('');
	const picked = $derived(choices.rows.find((t) => t.id === pickedId) ?? choices.rows[0]);
	const dayOf = (t: TodoChoice) =>
		!t.due_day ? 'no day' : t.due_day === today ? 'today' : dateText(t.due_day);
	// The kind of timer that was used last is the one offered, until another is chosen here.
	let modePick = $state<TimerMode | null>(null);
	const mode = $derived(modePick ?? timer.settings.mode);
	// The to-do being timed, for its estimate.
	const timed = liveQuery<TodoRow>(ONE_SQL, () => [timer.cursor?.itemId ?? ''], TODO_TABLES);

	const log = liveQuery<SessionRow>(
		SESSIONS_BETWEEN_SQL,
		() => daySessionsParams(today),
		TIME_TABLES
	);
	const week = liveQuery<EstimateRow>(
		ESTIMATES_SQL,
		() => [dayRange(mondayOf(today))[0]],
		TIME_TABLES
	);

	const minText = (ms: number) => durationText(Math.max(0, wholeMin(ms)));
	const lengthOf = (s: SessionRow) => (s.ended_at ?? Date.now()) - s.started_at;
	const todayMs = $derived(
		log.rows
			.filter((s) => s.kind !== 'break' && s.ended_at !== null)
			.reduce((sum, s) => sum + (s.ended_at! - s.started_at), 0) +
			(timer.running && !onBreak ? timer.elapsed - (c?.spentMs ?? 0) : 0)
	);
	const blocksDone = $derived(
		// Blocks that ran to their end. One that was paused on the way is still one block.
		log.rows.filter((s) => s.kind === 'focus' && s.completed).length
	);
	const kindText = (s: SessionRow) =>
		s.kind === 'focus'
			? `block ${s.block_no ?? ''}`.trim()
			: s.kind === 'manual'
				? 'added by hand'
				: s.kind === 'break'
					? ''
					: 'stopwatch';

	const rounds = $derived(
		Array.from({ length: BLOCKS }, (_, i) => {
			const n = i + 1;
			const done = !!c && (n < c.block || (n === c.block && c.phase === 'break'));
			const now = !!c && n === c.block && c.phase === 'focus';
			return { n, done, now, percent: done ? 100 : now ? timer.percent : 0 };
		})
	);

	const tracked = $derived(c?.itemId ? timer.trackedMs(c.itemId) : 0);
	const estimate = $derived(timed.rows[0]?.duration_min ?? null);

	const estimates = $derived(
		week.rows.map((r) => {
			const ms =
				timer.trackedMs(r.id) > 0 && timer.isTiming(r.id)
					? r.ms + timer.elapsed - (c?.spentMs ?? 0)
					: r.ms;
			const got = wholeMin(ms);
			const want = r.duration_min;
			const over = want !== null && got > want;
			return {
				id: r.id,
				title: r.title,
				live: timer.isTiming(r.id),
				over,
				text:
					want === null
						? `${durationText(got)} · no estimate`
						: over
							? `${durationText(got)} · ${durationText(got - want)} over`
							: `${durationText(got)} of ${durationText(want)}`,
				percent: want ? Math.min(100, Math.round((got / want) * 100)) : 100
			};
		})
	);

	const s = $derived(timer.settings);
	const setMinutes = (key: 'focusMin' | 'breakMin' | 'longMin', e: Event) =>
		timer.setSettings({ [key]: Number((e.currentTarget as HTMLInputElement).value) });
	const OPTIONS: { key: 'bell' | 'autoBreak' | 'autoFocus'; label: string }[] = [
		{ key: 'bell', label: 'Ring a soft bell when a block ends' },
		{ key: 'autoBreak', label: 'Start the break by itself' },
		{ key: 'autoFocus', label: 'Start the next focus block by itself' }
	];

	async function stopAndDone() {
		if (!c?.itemId) return;
		await actions.setDone(c.itemId, true);
	}
	/** The session that is running is thrown away. What was tracked before it is kept. */
	function discard() {
		const min = minText(timer.elapsed - (c?.spentMs ?? 0));
		if (confirm(`Stop, and throw away the ${min} since the timer was started last?`)) {
			void timer.discard();
		}
	}
	function removeSession(l: SessionRow) {
		const what =
			l.kind === 'break' ? 'this break' : `these ${minText(lengthOf(l))} of tracked time`;
		if (confirm(`Take away ${what}? This cannot be undone.`)) void timer.removeSession(l.id);
	}
</script>

<svelte:head><title>Time · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={`${minText(todayMs)} tracked today · ${blocksDone} ${blocksDone === 1 ? 'block' : 'blocks'} done`}
	title="Time"
>
	<AreaViews area="trackers" current="time" />
</PageHeader>

<Bar home="search" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col main">
		<Panel area="trackers" title="time / now">
			{#snippet meta()}<span>
					{!c ? 'no timer' : timer.running ? 'running' : 'paused'}
				</span>{/snippet}
			<div class="now">
				{#if c}
					<div class="top">
						<div class="todo">
							{#if c.itemId}
								<div class="k mono">{onBreak ? 'ON A BREAK FROM' : 'TIMING THIS TO-DO'}</div>
								<h3 class="serif">
									<a href={resolve('/tasks') + `?item=${c.itemId}`}>{timer.title}</a>
								</h3>
							{:else}
								<div class="k mono">{onBreak ? 'ON A BREAK' : 'TIMING, ON NO TO-DO YET'}</div>
								<h3 class="serif">No to-do yet</h3>
							{/if}
						</div>
						<div class="modes" role="group" aria-label="Kind of timer" data-area="trackers">
							<button
								type="button"
								class="btn"
								class:solid={!stopwatch}
								class:quiet={stopwatch}
								aria-pressed={!stopwatch}
								onclick={() => timer.setMode('pomodoro')}
							>
								Pomodoro
							</button>
							<button
								type="button"
								class="btn"
								class:solid={stopwatch}
								class:quiet={!stopwatch}
								aria-pressed={stopwatch}
								onclick={() => timer.setMode('stopwatch')}
							>
								Stopwatch
							</button>
						</div>
					</div>

					<div class="face">
						<div
							class="clock mono"
							class:rest={onBreak}
							role="timer"
							aria-label={`${clockText(stopwatch ? timer.elapsed : timer.remaining)} ${stopwatch ? 'so far' : 'left'}`}
						>
							{clockText(stopwatch ? timer.elapsed : timer.remaining)}
						</div>
						<div class="phase mono">
							{stopwatch ? 'counting up, no breaks' : phaseText(c)}
						</div>
					</div>

					{#if !stopwatch}
						<div class="rounds" role="img" aria-label={`Block ${c.block} of ${BLOCKS}`}>
							{#each rounds as r (r.n)}
								<div>
									<div class="track"><span style:width={`${r.percent}%`}></span></div>
									<div class="mono cap" class:on={r.now}>
										{r.n}{r.done ? ' done' : r.now ? ' now' : ''}
									</div>
								</div>
							{/each}
						</div>
					{/if}

					<div class="buttons" data-area="trackers">
						<button
							type="button"
							class="btn solid big"
							onclick={() => (timer.running ? timer.pause() : timer.resume())}
						>
							{timer.running ? 'Pause' : 'Start'}
						</button>
						{#if !stopwatch}
							<button type="button" class="btn" onclick={() => timer.next()}>
								{onBreak ? 'Skip the break' : 'Go to the break'}
							</button>
						{/if}
						<button type="button" class="btn quiet" onclick={() => timer.restart()}>
							Start this block over
						</button>
						<button type="button" class="btn quiet" onclick={() => timer.stop()}>Stop</button>
						{#if timer.running && !onBreak}
							<button type="button" class="btn quiet" onclick={discard}>Stop and discard</button>
						{/if}
						{#if c.itemId}
							<button type="button" class="btn end" onclick={stopAndDone}>
								Stop and mark done
							</button>
						{/if}
					</div>

					{#if c.itemId}
						<p class="line">
							This to-do: {minText(tracked)} tracked{estimate
								? ` of a ${durationText(estimate)} estimate`
								: ''}.
						</p>
					{:else}
						<p class="line">
							This time is on no to-do yet. Put it on one below, now or when you have stopped.
						</p>
					{/if}
				{:else}
					<div class="k mono">NO TIMER IS SET</div>
					<div class="pick">
						<label class="sr-only" for="t-find">Find the to-do to time</label>
						<input
							id="t-find"
							type="search"
							placeholder="Find a to-do by its name"
							autocomplete="off"
							bind:value={find}
						/>
						<div class="choices" role="group" aria-label="The to-do to time">
							{#each choices.rows as t (t.id)}
								<button
									type="button"
									class="choice"
									class:on={t.id === picked?.id}
									aria-pressed={t.id === picked?.id}
									onclick={() => (pickedId = t.id)}
								>
									<span class="name">{t.title}</span>
									<span class="mono day">{dayOf(t)}</span>
								</button>
							{/each}
						</div>
					</div>
					{#if picked}
						<div class="modes" role="group" aria-label="Kind of timer" data-area="trackers">
							<button
								type="button"
								class="btn"
								class:solid={mode === 'pomodoro'}
								class:quiet={mode !== 'pomodoro'}
								aria-pressed={mode === 'pomodoro'}
								onclick={() => (modePick = 'pomodoro')}
							>
								Pomodoro, {s.focusMin} min blocks
							</button>
							<button
								type="button"
								class="btn"
								class:solid={mode === 'stopwatch'}
								class:quiet={mode !== 'stopwatch'}
								aria-pressed={mode === 'stopwatch'}
								onclick={() => (modePick = 'stopwatch')}
							>
								Stopwatch
							</button>
						</div>
						<div class="buttons" data-area="trackers">
							<button
								type="button"
								class="btn solid big"
								onclick={() => timer.start(picked.id, mode)}
							>
								Start
							</button>
						</div>
						<p class="line">
							Or press the start button on any to-do, or type
							<span class="mono">/start</span> and a few words of its name in the bar.
						</p>
					{:else if choices.ready}
						<p class="line">
							{find.trim()
								? 'No open to-do has that in its name.'
								: 'There is no open to-do to time. Add one in the bar above.'}
						</p>
					{/if}
					<div class="buttons free" data-area="trackers">
						<button type="button" class="btn quiet" onclick={() => timer.startFree(mode)}>
							Start with no to-do
						</button>
						<span class="line">Decide afterwards what the time was for.</span>
					</div>
				{/if}
			</div>
		</Panel>

		<Panel area="trackers" title="time / today">
			{#snippet meta()}<span>{minText(todayMs)} on to-dos</span>{/snippet}
			{#each log.rows as l (l.id)}
				<div class="log" class:rest={l.kind === 'break'} class:live={l.ended_at === null}>
					<span class="span mono">
						{clockTime(l.started_at)}–{l.ended_at === null ? 'now' : clockTime(l.ended_at)}
					</span>
					<span class="what">
						{#if l.kind === 'break'}
							Break
						{:else if l.item_id === null}
							<select
								class="put"
								aria-label={`Put the time from ${clockTime(l.started_at)} on a to-do`}
								onchange={(e) => {
									const id = e.currentTarget.value;
									if (id) void timer.putOnTodo(id, l.id);
								}}
							>
								<option value="">No to-do yet. Put it on…</option>
								{#each allChoices.rows as t (t.id)}
									<option value={t.id}>{t.title}</option>
								{/each}
							</select>
						{:else}
							{l.title ?? 'A deleted to-do'}
						{/if}
					</span>
					<span class="mono kind">{kindText(l)}</span>
					<span class="mono dur">
						{l.ended_at === null
							? clockText(timer.elapsed - (c?.spentMs ?? 0))
							: minText(lengthOf(l))}
					</span>
					{#if l.ended_at !== null}
						<button
							type="button"
							class="x"
							aria-label={`Take away ${l.kind === 'break' ? 'the break' : (l.title ?? (l.item_id === null ? 'the time on no to-do' : 'the time'))} from ${clockTime(l.started_at)} to ${clockTime(l.ended_at)}`}
							onclick={() => removeSession(l)}
						>
							<XIcon />
						</button>
					{:else}
						<span class="x" aria-hidden="true"></span>
					{/if}
				</div>
			{:else}
				{#if log.ready}<p class="empty">Nothing was tracked today.</p>{/if}
			{/each}
			<p class="foot">
				Breaks are kept, and they do not count as time on a to-do. Calendar, under Activity, shows
				the same blocks.
			</p>
		</Panel>
	</div>

	<div class="col side">
		<Panel area="trackers" title="time / against the estimate">
			{#snippet meta()}<span>this week</span>{/snippet}
			{#each estimates as e (e.id)}
				<a class="est" href={resolve('/tasks') + `?item=${e.id}`}>
					<span class="row">
						<span class="what" class:live={e.live}>{e.title}</span>
						<span class="mono text" class:over={e.over}>{e.text}</span>
					</span>
					<span class="track" aria-hidden="true">
						<span class:over={e.over} style:width={`${e.percent}%`}></span>
					</span>
				</a>
			{:else}
				{#if week.ready}<p class="empty">No time was tracked this week.</p>{/if}
			{/each}
			<p class="foot">Time over the estimate is written out, and its bar is full and darker.</p>
		</Panel>

		<Panel area="trackers" title="time / pomodoro">
			{#snippet meta()}<span>your lengths</span>{/snippet}
			<div class="q-pills lengths">
				<label class="q-pill">
					<span class="q-k">FOCUS, MIN</span>
					<input
						type="number"
						min="1"
						max="180"
						value={s.focusMin}
						onchange={(e) => setMinutes('focusMin', e)}
					/>
				</label>
				<label class="q-pill">
					<span class="q-k">BREAK, MIN</span>
					<input
						type="number"
						min="1"
						max="60"
						value={s.breakMin}
						onchange={(e) => setMinutes('breakMin', e)}
					/>
				</label>
				<label class="q-pill">
					<span class="q-k">LONG BREAK, AFTER 4</span>
					<input
						type="number"
						min="1"
						max="120"
						value={s.longMin}
						onchange={(e) => setMinutes('longMin', e)}
					/>
				</label>
			</div>
			{#each OPTIONS as o (o.key)}
				<label class="opt">
					<input
						type="checkbox"
						checked={s[o.key]}
						onchange={(e) => timer.setSettings({ [o.key]: e.currentTarget.checked })}
					/>
					<span>{o.label}</span>
				</label>
			{/each}
		</Panel>

		<div class="strip dashed">
			The timer keeps going when you leave this screen. It stays at the top of every screen until
			you stop it, and it is still right after a reload.
		</div>
	</div>
</div>

<style>
	.main {
		flex: 1.7 1 520px;
	}
	.side {
		flex: 1 1 320px;
	}
	.now {
		padding: 20px 24px 22px;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-start;
		justify-content: space-between;
		gap: 12px 24px;
	}
	.todo {
		flex: 1 1 300px;
		min-width: 0;
	}
	.k {
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	h3 {
		margin-top: 4px;
		font-size: 26px;
		line-height: 1.25;
		font-weight: 600;
	}
	h3 a {
		color: var(--ink);
		text-decoration: none;
	}
	h3 a:hover {
		text-decoration: underline;
	}
	.modes {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.face {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 6px 20px;
		margin-top: 22px;
	}
	.clock {
		font-size: 96px;
		line-height: 1;
		font-weight: 500;
		letter-spacing: -0.03em;
	}
	.clock.rest {
		color: var(--ink-2);
	}
	.phase {
		font-size: 13px;
		color: var(--ink-2);
	}
	.rounds {
		display: grid;
		grid-template-columns: repeat(4, minmax(0, 1fr));
		gap: 6px;
		margin-top: 18px;
	}
	.track {
		display: block;
		height: 10px;
		border-radius: 3px;
		background: var(--line-2);
		overflow: hidden;
	}
	.track span {
		display: block;
		height: 100%;
		background: var(--trackers);
	}
	.track span.over {
		background: var(--journal-dark);
	}
	.cap {
		margin-top: 6px;
		font-size: 11px;
		color: var(--muted);
	}
	.cap.on {
		color: var(--ink);
		font-weight: 600;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 22px;
	}
	.buttons .btn {
		min-height: 48px;
	}
	.buttons.free {
		align-items: center;
		margin-top: 14px;
	}
	.buttons.free .btn {
		min-height: 40px;
	}
	.buttons.free .line {
		margin-top: 0;
	}
	.put {
		max-width: 100%;
		min-height: 30px;
		padding: 0 6px;
		border: 1px dashed var(--line);
		border-radius: var(--radius-s);
		background: transparent;
		font: inherit;
		color: var(--ink-2);
	}
	.big {
		min-width: 120px;
		font-size: 15px;
	}
	.end {
		margin-left: auto;
	}
	.line {
		margin-top: 18px;
		color: var(--ink-2);
	}
	.line .mono {
		font-size: 12px;
		color: var(--ink);
	}
	.pick input {
		width: 100%;
		min-height: 44px;
		margin: 6px 0 8px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.choices {
		display: flex;
		flex-direction: column;
		margin-bottom: 14px;
	}
	.choice {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		padding: 0 12px;
		border: 0;
		border-left: 3px solid transparent;
		border-top: 1px solid var(--line-3);
		background: none;
		font: inherit;
		text-align: left;
		color: var(--ink);
	}
	.choice:first-child {
		border-top: 0;
	}
	.choice:hover {
		background: var(--trackers-wash);
	}
	.choice.on {
		border-left-color: var(--trackers);
		background: var(--trackers-wash);
		font-weight: 600;
	}
	.choice .name {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.choice .day {
		font-size: 12px;
		font-weight: 400;
		color: var(--muted);
	}
	.x {
		flex: 0 0 32px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 32px;
		margin-right: -8px;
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
	.log {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 46px;
		padding: 0 14px;
		border-top: 1px solid var(--line-3);
	}
	.log:first-of-type {
		border-top: 0;
	}
	.log.rest {
		color: var(--muted);
	}
	.log.live {
		background: var(--trackers-wash);
		font-weight: 600;
	}
	.span {
		flex: 0 0 96px;
		font-size: 12px;
		font-weight: 400;
		color: var(--muted);
	}
	.what {
		flex: 1;
		min-width: 0;
	}
	.what.live {
		font-weight: 600;
	}
	.kind {
		font-size: 12px;
		font-weight: 400;
		color: var(--muted);
	}
	.dur {
		flex: 0 0 60px;
		text-align: right;
		font-size: 12px;
		font-weight: 400;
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
	.est {
		display: block;
		padding: 10px 14px 12px;
		border-top: 1px solid var(--line-3);
		color: inherit;
		text-decoration: none;
	}
	.est:first-of-type {
		border-top: 0;
	}
	.est .row {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: 12px;
	}
	.est .track {
		height: 8px;
		margin-top: 8px;
	}
	.text {
		flex: 0 0 auto;
		font-size: 12px;
		color: var(--ink-2);
	}
	.text.over {
		color: var(--journal-dark);
	}
	.lengths {
		margin: 0;
		padding: 14px 14px 10px;
	}
	.lengths input {
		width: 72px;
	}
	.opt {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 46px;
		padding: 0 14px;
		border-top: 1px solid var(--line-3);
	}
	.opt input {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--trackers);
	}
	.strip {
		padding: 12px 14px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}
	@media (max-width: 560px) {
		.clock {
			font-size: 64px;
		}
		.end {
			margin-left: 0;
		}
	}
</style>
