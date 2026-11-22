<script lang="ts">
	// Calendar, Activity mode: when you made and changed things, over the last 7 days.
	// A filled mark is a new item. An outlined mark is an edit. The colour is the area.
	import Bar from '#lib/bar/Bar.svelte';
	import ModeSwitch from '#lib/components/ModeSwitch.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import {
		ACTIVITY_SQL,
		ACTIVITY_TABLES,
		activityMarks,
		type ChangeLogRow,
		type Mark
	} from '#lib/data/calendar.js';
	import { SESSIONS_BETWEEN_SQL, TIME_TABLES, type SessionRow } from '#lib/data/time.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { kindOf, type ItemKind } from '#lib/design/kinds.js';
	import { itemHref } from '#lib/design/links.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import {
		addDays,
		clockTime,
		dayOfMonth,
		dayRange,
		monthShort,
		shortDay,
		toDay,
		type Day,
		durationText
	} from '#lib/utils/dates.js';

	const HOUR_PX = 26;
	const MARK_PX = 18;

	const today = $derived(clock.today);
	const days = $derived([6, 5, 4, 3, 2, 1, 0].map((back) => addDays(today, -back)));
	const rows = liveQuery<ChangeLogRow>(
		ACTIVITY_SQL,
		() => [dayRange(addDays(today, -6))[0], dayRange(today)[1]],
		ACTIVITY_TABLES
	);
	const marks = $derived(activityMarks(rows.rows));

	// Time tracked with the timer, for each of the seven days. Breaks are left out.
	const sessions = liveQuery<SessionRow>(
		SESSIONS_BETWEEN_SQL,
		() => [dayRange(addDays(today, -6))[0], dayRange(today)[1]],
		TIME_TABLES
	);
	const trackedDays = $derived.by(() => {
		const byDay: Record<string, { day: string; ms: number; titles: string[] }> = {};
		for (const s of sessions.rows) {
			if (s.kind === 'break' || s.ended_at === null) continue;
			const day = toDay(new Date(s.started_at));
			const d = (byDay[day] ??= { day, ms: 0, titles: [] });
			d.ms += s.ended_at - s.started_at;
			if (s.title && !d.titles.includes(s.title)) d.titles.push(s.title);
		}
		return Object.values(byDay).sort((a, b) => b.day.localeCompare(a.day));
	});
	const trackedMs = $derived(trackedDays.reduce((sum, d) => sum + d.ms, 0));

	// ---- filters ----
	const KINDS: { kind: ItemKind; label: string }[] = [
		{ kind: 'note', label: 'notes' },
		{ kind: 'todo', label: 'to-dos' },
		{ kind: 'journal', label: 'journal' },
		{ kind: 'saved', label: 'saved' },
		{ kind: 'event', label: 'events' }
	];
	let off = $state<Record<string, boolean>>({});
	const toggle = (key: string) => (off = { ...off, [key]: !off[key] });
	const shown = $derived(marks.filter((m) => !off[m.kind] && !off[m.act] && m.kind !== 'capture'));
	const countable = $derived(marks.filter((m) => m.kind !== 'capture'));

	// ---- placing marks: two marks at the same time sit side by side ----
	interface Placed extends Mark {
		top: number;
		height: number;
		lane: number;
		lanes: number;
	}
	const byDay = $derived.by(() => {
		// Built fresh on each run and never changed afterwards, so a plain map is enough.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const out = new Map<Day, Placed[]>();
		for (const day of days) out.set(day, []);
		for (const m of shown) {
			const list = out.get(toDay(new Date(m.at)));
			if (!list) continue;
			const d = new Date(m.at);
			const top = ((d.getHours() * 60 + d.getMinutes()) / 60) * HOUR_PX;
			list.push({
				...m,
				top,
				height: Math.max((m.minutes / 60) * HOUR_PX, MARK_PX),
				lane: 0,
				lanes: 1
			});
		}
		for (const list of out.values()) {
			let group: Placed[] = [];
			let end = -1;
			const settle = () => {
				const lanes = Math.max(1, ...group.map((p) => p.lane + 1));
				for (const p of group) p.lanes = lanes;
			};
			for (const p of list) {
				if (p.top >= end) {
					settle();
					group = [];
				}
				const taken = new Set(group.filter((g) => g.top + g.height > p.top).map((g) => g.lane));
				let lane = 0;
				while (taken.has(lane)) lane++;
				p.lane = lane;
				group.push(p);
				end = Math.max(end, p.top + p.height);
			}
			settle();
		}
		return out;
	});

	let picked = $state<Day | null>(null);
	const selected = $derived(picked && days.includes(picked) ? picked : today);
	const dayMarks = $derived(byDay.get(selected) ?? []);

	const what = (m: Mark) => {
		const noun =
			kindOf(m.kind).noun === 'line'
				? 'entry'
				: kindOf(m.kind).noun === 'link'
					? 'saved item'
					: kindOf(m.kind).noun;
		return m.act === 'new' ? `new ${noun}` : `${noun} edit`;
	};
	const detail = (m: Mark) =>
		[m.detail ? `changed: ${m.detail}` : '', m.minutes >= 2 ? `${m.minutes} min` : '']
			.filter(Boolean)
			.join(' · ');
	const hrefFor = (m: Mark) => itemHref({ kind: m.kind, id: m.itemId });

	const sums = $derived(
		KINDS.map((k) => {
			const mine = countable.filter((m) => m.kind === k.kind);
			const made = mine.filter((m) => m.act === 'new').length;
			return { ...k, total: mine.length, sub: `${made} new, ${mine.length - made} edited` };
		})
	);
	const busiest = $derived.by(() => {
		let best: { day: Day; n: number } | null = null;
		for (const day of days) {
			const n = countable.filter((m) => toDay(new Date(m.at)) === day).length;
			if (n > 0 && (!best || n > best.n)) best = { day, n };
		}
		return best;
	});
	const hours = Array.from({ length: 24 }, (_, i) => (i < 10 ? '0' + i : String(i)));
</script>

<svelte:head><title>Calendar activity · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={`activity · last 7 days · ${dayOfMonth(days[0])} ${monthShort(days[0])} to ${dayOfMonth(today)} ${monthShort(today)} · ${shown.length} of ${countable.length} changes`}
	title="Calendar"
/>

<Bar />
<ModeSwitch mode="activity" />

<div class="stack">
	<Panel area="calendar" title="calendar / activity">
		{#snippet meta()}
			<span class="filters" role="group" aria-label="Show">
				{#each KINDS as k (k.kind)}
					<button
						type="button"
						data-area={kindOf(k.kind).area}
						aria-pressed={!off[k.kind]}
						onclick={() => toggle(k.kind)}
					>
						<span class="sw" aria-hidden="true"></span>{k.label}
					</button>
				{/each}
				<button type="button" aria-pressed={!off.new} onclick={() => toggle('new')}>
					<span class="sw sw-new" aria-hidden="true"></span>new
				</button>
				<button type="button" aria-pressed={!off.edit} onclick={() => toggle('edit')}>
					<span class="sw sw-edit" aria-hidden="true"></span>edited
				</button>
			</span>
		{/snippet}
		<div class="scroll-x">
			<div class="grid">
				<div class="head mono" role="group" aria-label="Day">
					<span class="gutter"></span>
					{#each days as d (d)}
						<button
							type="button"
							aria-pressed={d === selected}
							class:today={d === today}
							onclick={() => (picked = d)}
						>
							{shortDay(d)}{d === today ? ' · today' : ''}
							<span class="n">· {byDay.get(d)?.length ?? 0}</span>
						</button>
					{/each}
				</div>
				<div class="body" style:height="{24 * HOUR_PX}px" style:--hour="{HOUR_PX}px">
					<div class="gutter hours mono" aria-hidden="true">
						{#each hours as h (h)}<div>{h}</div>{/each}
					</div>
					{#each days as d (d)}
						<div class="daycol" class:selected={d === selected}>
							{#each byDay.get(d) ?? [] as m (m.key)}
								<div
									class="mark {m.act}"
									data-area={kindOf(m.kind).area}
									title="{clockTime(m.at)} · {what(m)} · {m.title}"
									style:top="{m.top}px"
									style:height="{m.height}px"
									style:left="calc({(m.lane / m.lanes) * 100}% + 3px)"
									style:width="calc({100 / m.lanes}% - 6px)"
								>
									<span class="verb mono">{m.act === 'new' ? 'NEW' : 'EDIT'}</span>{m.title}
								</div>
							{/each}
						</div>
					{/each}
				</div>
			</div>
		</div>
	</Panel>

	<div class="cols">
		<div class="col main">
			<Panel
				area="calendar"
				title={`activity / ${selected === today ? 'today' : shortDay(selected).toLowerCase()}`}
			>
				{#snippet meta()}<span>
						{dayMarks.length}
						{dayMarks.length === 1 ? 'change' : 'changes'}
					</span>{/snippet}
				{#each dayMarks as m (m.key)}
					<a class="line" href={hrefFor(m)} data-area={kindOf(m.kind).area}>
						<span class="at mono">{clockTime(m.at)}</span>
						<span class="what mono {m.act}">{what(m)}</span>
						<span class="title">{m.title}</span>
						<span class="detail">{detail(m)}</span>
					</a>
				{:else}
					{#if rows.ready}<p class="empty">Nothing to show for this day with these filters.</p>{/if}
				{/each}
			</Panel>
		</div>

		<div class="col side">
			<Panel area="tasks" title="activity / time tracked">
				{#snippet meta()}<span>
						{durationText(Math.floor(trackedMs / 60_000))} in 7 days
					</span>{/snippet}
				{#each trackedDays as d (d.day)}
					<div class="tracked">
						<span class="mono day">{d.day === today ? 'Today' : shortDay(d.day)}</span>
						<span class="what">{d.titles.join(', ')}</span>
						<span class="mono dur">{durationText(Math.floor(d.ms / 60_000))}</span>
					</div>
				{:else}
					{#if sessions.ready}
						<p class="tracked none">
							No time was tracked. Start the timer on a to-do to see it here.
						</p>
					{/if}
				{/each}
			</Panel>

			<Panel area="calendar" title="activity / 7 days">
				<div class="sums">
					<div class="tiles">
						{#each sums as s (s.kind)}
							<div data-area={kindOf(s.kind).area}>
								<div class="num serif">{s.total}</div>
								<div class="cap mono">{s.label}</div>
								<div class="sub">{s.sub}</div>
							</div>
						{/each}
					</div>
					{#if busiest}
						<p>
							The busiest day was {busiest.day === today ? 'today' : shortDay(busiest.day)}, with {busiest.n}
							changes.
						</p>
					{/if}
					<p class="quiet">Ticking a to-do or a habit is not counted as an edit.</p>
					<div class="later"><strong>Later:</strong> ask what you worked on in a week.</div>
				</div>
			</Panel>
		</div>
	</div>
</div>

<style>
	.stack {
		display: flex;
		flex-direction: column;
		gap: var(--gap);
		margin-top: var(--gap);
	}
	.filters {
		display: inline-flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.filters button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 30px;
		padding: 0 10px;
		border: 1px solid #9dbfcd;
		border-radius: var(--radius-s);
		background: transparent;
		color: var(--calendar-dark);
		font: inherit;
	}
	.filters button[aria-pressed='true'] {
		border-color: var(--calendar);
		background: var(--panel);
		color: var(--ink);
	}
	.sw {
		width: 10px;
		height: 10px;
		border: 1px solid var(--a, var(--muted));
		border-radius: 3px;
		background: var(--a, var(--muted));
	}
	.sw.sw-new {
		border-color: var(--muted);
		background: var(--muted);
	}
	.sw.sw-edit {
		border-color: var(--muted);
		background: var(--panel);
	}

	.grid {
		min-width: 760px;
		padding: 0 12px 12px;
	}
	.head,
	.body {
		display: grid;
		grid-template-columns: 36px repeat(7, minmax(0, 1fr));
	}
	.head {
		gap: 0;
		padding: 8px 0;
		font-size: 12px;
	}
	.head button {
		min-height: 32px;
		margin: 0 4px;
		padding: 0 8px;
		border: 0;
		border-radius: var(--radius-s);
		background: transparent;
		color: var(--ink-2);
		font: inherit;
		text-align: left;
	}
	.head button.today {
		color: var(--calendar-dark);
		font-weight: 600;
	}
	.head button[aria-pressed='true'] {
		background: var(--calendar);
		color: #fff;
		font-weight: 600;
	}
	.head .n {
		font-weight: 400;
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
		font-size: 10px;
		color: var(--muted);
	}
	.hours div {
		height: var(--hour);
		padding: 2px 0 0 2px;
	}
	.daycol {
		position: relative;
		min-width: 0;
		border-left: 1px solid var(--line-3);
	}
	.daycol.selected {
		background: var(--calendar-wash);
	}
	.mark {
		position: absolute;
		padding: 0 5px;
		border: 1px solid var(--a-line);
		border-radius: 5px;
		background: var(--panel);
		color: var(--a-dark);
		font-size: 11px;
		line-height: 16px;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.mark.new {
		border-color: var(--a-tint);
		background: var(--a-tint);
	}
	.verb {
		margin-right: 5px;
		font-size: 9px;
		letter-spacing: 0.04em;
	}

	.cols {
		display: flex;
		flex-wrap: wrap;
		gap: var(--gap);
	}
	.col {
		min-width: 0;
	}
	.main {
		flex: 1.5 1 480px;
	}
	.side {
		flex: 1 1 320px;
	}
	.line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 12px;
		min-height: 44px;
		padding: 6px 14px;
		border-top: 1px solid var(--line-3);
		color: var(--ink);
		text-decoration: none;
	}
	.line:first-of-type {
		border-top: 0;
	}
	.at {
		flex: 0 0 42px;
		font-size: 12px;
		color: var(--muted);
	}
	.what {
		flex: 0 0 104px;
		padding: 2px 0;
		border: 1px solid var(--a-line);
		border-radius: var(--radius-xs);
		background: var(--panel);
		color: var(--a-dark);
		font-size: 11px;
		text-align: center;
	}
	.what.new {
		border-color: var(--a-tint);
		background: var(--a-tint);
	}
	.title {
		flex: 1 1 160px;
		min-width: 0;
		font-weight: 500;
	}
	.detail {
		font-size: 13px;
		color: var(--muted);
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
	.sums {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px 16px 16px;
		color: var(--ink-2);
	}
	.tiles {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(96px, 1fr));
		gap: 8px;
	}
	.tiles > div {
		min-width: 0;
		padding: 8px 10px;
		border: 1px solid var(--line-2);
		border-radius: var(--radius-s);
	}
	.num {
		font-size: 26px;
		line-height: 1.1;
		font-weight: 600;
		color: var(--ink);
	}
	.cap {
		margin-top: 2px;
		font-size: 11px;
		color: var(--a-dark);
	}
	.sub {
		margin-top: 2px;
		font-size: 12px;
		color: var(--muted);
	}
	.quiet {
		font-size: 13px;
		color: var(--muted);
	}
	.later {
		padding: 10px 12px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-s);
	}
	.tracked {
		display: flex;
		align-items: baseline;
		gap: 12px;
		min-height: 40px;
		padding: 8px 14px;
		border-top: 1px solid var(--line-3);
	}
	.tracked:first-of-type {
		border-top: 0;
	}
	.tracked .day {
		flex: 0 0 52px;
		font-size: 12px;
		color: var(--muted);
	}
	.tracked .what {
		flex: 1;
		min-width: 0;
	}
	.tracked .dur {
		font-size: 12px;
	}
	.tracked.none {
		color: var(--ink-2);
	}
</style>
