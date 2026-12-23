<script lang="ts">
	// Custom trackers: anything that is logged each time it happens, such as a nap or a watered
	// plant. The list on top, then the history of the one that is selected and its details.
	import { tick } from 'svelte';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import AreaViews from '#lib/components/AreaViews.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PlusIcon from '#lib/components/PlusIcon.svelte';
	import ShareLabel from '#lib/components/ShareLabel.svelte';
	import TrackerAlertsEditor from '#lib/components/TrackerAlertsEditor.svelte';
	import TrackerGrid from '#lib/components/TrackerGrid.svelte';
	import XIcon from '#lib/components/XIcon.svelte';
	import { parseTags } from '#lib/data/items.js';
	import {
		DAY_MIN,
		LOG_KINDS,
		MIN,
		amountText,
		elapsedText,
		readAmount,
		waitText
	} from '#lib/data/tracker-words.js';
	import {
		LOGS_OF_SQL,
		TRACKER_TABLES,
		alertText,
		buttonWord,
		dayBlocks,
		inDays,
		laterTime,
		stripPlace,
		summaryText,
		usualWait,
		waitAlert,
		waitsOf,
		type LogKind,
		type LogRow,
		type TrackerView
	} from '#lib/data/trackers.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { trackerHref } from '#lib/design/links.js';
	import { liveTrackers } from '#lib/trackers/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import {
		addDays,
		atOnDay,
		clockTime,
		dateText,
		dayRange,
		mondayOf,
		shortDay,
		toDay
	} from '#lib/utils/dates.js';
	import { count } from '#lib/utils/words.js';

	const today = $derived(clock.today);
	const now = $derived(clock.now);
	/** Three weeks of squares, ending with the week of today. */
	const from = $derived(addDays(mondayOf(today), -14));

	const live = liveTrackers();
	const views = $derived(live.views);
	const selectedId = $derived(page.url.searchParams.get('tracker'));
	const selected = $derived(views.find((v) => v.row.id === selectedId) ?? views[0] ?? null);
	/** True while the alerts of the selected tracker are being changed. */
	const editing = $derived(page.url.searchParams.has('alerts'));
	const hrefFor = trackerHref;

	const row = $derived(selected?.row ?? null);
	const status = $derived(selected?.status ?? null);
	const wait = $derived(selected ? waitAlert(selected.alerts) : null);
	const isSpan = $derived(row?.log_kind === 'span');

	// ---- the history of the selected tracker ----

	// The squares read four weeks of logs. The waits of a filter that is changed every 60 days
	// go back much further, so the newest logs of the selected tracker are asked for by count.
	const recent = liveQuery<LogRow>(LOGS_OF_SQL, () => [row?.id ?? '', 9], TRACKER_TABLES);

	/** The hours the strips cover: 06 to 20, and wider when a span lies outside them. */
	const hours = $derived.by((): [number, number] => {
		let a = 6;
		let b = 20;
		for (const l of selected?.logs ?? []) {
			if (l.started_at < dayRange(addDays(today, -6))[0]) continue;
			const start = new Date(l.started_at);
			const end = new Date(l.ended_at ?? now);
			a = Math.min(a, start.getHours());
			// A span that ends on a later day runs to the end of its strip.
			b = Math.max(
				b,
				toDay(end) === toDay(start) ? Math.ceil(end.getHours() + end.getMinutes() / 60) : 24
			);
		}
		return [a - (a % 2), Math.min(24, b + (b % 2))];
	});
	const hourMarks = $derived(
		Array.from({ length: (hours[1] - hours[0]) / 2 + 1 }, (_, i) => hours[0] + i * 2)
	);
	const strips = $derived(
		!selected || !isSpan
			? []
			: Array.from({ length: 7 }, (_, i) => {
					const day = addDays(today, -i);
					const next = selected.status.next;
					return {
						day,
						...dayBlocks(selected.logs, day, hours[0], hours[1], now),
						nowAt: day === today ? stripPlace(now, day, hours[0], hours[1]) : null,
						alertAt:
							day === today && next && next.at > now
								? stripPlace(next.at, day, hours[0], hours[1])
								: null
					};
				})
	);

	const waits = $derived(selected && !isSpan ? waitsOf(recent.rows, wait, now).slice(0, 8) : []);
	const usual = $derived(usualWait(waits));
	const lateCount = $derived(waits.filter((w) => w.at !== null && w.late > 0).length);
	const endedCount = $derived(waits.filter((w) => w.at !== null).length);
	/** The waits as bars. With an alert in days they are measured in days, otherwise in minutes. */
	const waitBars = $derived.by(() => {
		const byDay = !wait || inDays(wait);
		const size = (w: (typeof waits)[number]) => (byDay ? w.days : w.ms / MIN);
		const limit = wait?.minutes ? (byDay ? wait.minutes / DAY_MIN : wait.minutes) : null;
		const scale = Math.max(limit ?? 0, ...waits.map(size), 1) * 1.15;
		const text = (n: number) => (byDay ? count(n, 'day') : waitText(Math.floor(n)));
		return {
			limit: limit === null ? null : (limit / scale) * 100,
			limitText: limit === null ? '' : text(limit),
			rows: waits.map((w) => {
				const n = size(w);
				const ok = limit === null ? n : Math.min(n, limit);
				return {
					key: w.at ?? 0,
					when: w.at === null ? 'so far' : dateText(toDay(new Date(w.at))),
					ok: (ok / scale) * 100,
					late: ((n - ok) / scale) * 100,
					text: text(n) + (w.late > 0 ? ` · ${byDay ? w.late : waitText(w.late)} late` : ''),
					over: w.late > 0,
					going: w.at === null
				};
			})
		};
	});

	// ---- the numbers and the logs of today ----

	const todayLogs = $derived(
		(selected?.logs ?? []).filter((l) => l.started_at >= dayRange(today)[0]).reverse()
	);
	const tiles = $derived.by((): { value: string; cap: string }[] => {
		if (!selected || !row || !status) return [];
		const times = {
			value: String(todayLogs.length),
			cap: todayLogs.length === 1 ? 'time today' : 'times today'
		};
		const since = {
			value: status.sinceMs === null ? '–' : status.sinceText.replace(/^running /, ''),
			cap: status.running ? 'running now' : 'since the last time'
		};
		if (row.log_kind === 'span') {
			const ms = todayLogs.reduce((sum, l) => sum + ((l.ended_at ?? now) - l.started_at), 0);
			return [since, times, { value: elapsedText(ms), cap: 'in all today' }];
		}
		if (row.log_kind === 'amount') {
			const sum = todayLogs.reduce((n, l) => n + (l.amount ?? 0), 0);
			return [since, { value: amountText(sum, null), cap: `${row.unit ?? 'in all'} today` }, times];
		}
		const byDay = !wait || inDays(wait);
		return [
			since,
			{
				value: usual ? (byDay ? String(usual.days) : elapsedText(usual.ms)) : '–',
				cap: byDay ? 'days, the usual wait' : 'the usual wait'
			},
			{ value: `${lateCount} of ${endedCount}`, cap: 'waits were late' }
		];
	});

	const logText = (l: LogRow): string => {
		const much = l.amount !== null ? `, ${amountText(l.amount, row?.unit ?? null)}` : '';
		if (l.ended_at === null) return `${clockTime(l.started_at)}, running`;
		if (l.ended_at === l.started_at) return clockTime(l.started_at) + much;
		return `${clockTime(l.started_at)} to ${clockTime(l.ended_at)}${much}`;
	};
	const logLength = (l: LogRow): string =>
		l.ended_at !== l.started_at ? elapsedText((l.ended_at ?? now) - l.started_at) : '';

	// ---- what the buttons do ----

	// The tracker's own word if it has one, such as "Watered". The plain words say "now" too.
	const logLabel = $derived(
		!row
			? ''
			: row.verb && row.log_kind !== 'amount'
				? buttonWord(row.log_kind, row.verb, !!status?.running)
				: row.log_kind === 'span'
					? status?.running
						? 'End it now'
						: 'Start now'
					: (row.verb ?? 'Log it now')
	);
	let amount = $state('');
	const amountNumber = $derived(readAmount(amount));

	async function log(v: TrackerView) {
		if (v.row.log_kind === 'amount') {
			// An amount needs its number: the tracker opens with the field for it ready.
			await goto(hrefFor(v.row.id), { reset: false });
			await tick();
			document.getElementById('t-amount')?.focus();
			return;
		}
		await actions.logNow(v.row.id);
	}

	async function logAmount(e: SubmitEvent) {
		e.preventDefault();
		if (!row || amountNumber === null) return;
		await actions.logNow(row.id, amountNumber);
		amount = '';
	}

	/** "Later": the alert is asked again tomorrow morning for a wait in days, in 15 minutes otherwise. */
	const laterIsTomorrow = $derived(!!status?.next && inDays(status.next.alert));
	async function later() {
		if (!row || !status?.next) return;
		await actions.updateTracker(row.id, { snoozedUntil: laterTime(status.next, Date.now()) });
	}

	// A time that was not now: the day, the time, and for a span the time it ended.
	let pastDay = $state('');
	let pastFrom = $state('');
	let pastTo = $state('');
	let pastAmount = $state('');
	let pastWrong = $state('');
	async function addPast(e: SubmitEvent) {
		e.preventDefault();
		if (!row) return;
		const day = pastDay || today;
		if (!pastFrom) {
			pastWrong = 'Give the time it happened.';
			return;
		}
		const start = atOnDay(day, pastFrom);
		let end: number | undefined;
		if (row.log_kind === 'span') {
			if (!pastTo) {
				pastWrong = 'Give the time it ended.';
				return;
			}
			end = atOnDay(day, pastTo);
			// An end before the start is an end on the next day.
			if (end < start) end = atOnDay(addDays(day, 1), pastTo);
		}
		if ((end ?? start) > Date.now()) {
			pastWrong = 'That time has not come yet.';
			return;
		}
		const much = readAmount(pastAmount);
		if (row.log_kind === 'amount' && much === null) {
			pastWrong = 'Give the amount.';
			return;
		}
		pastWrong = '';
		await actions.logTracker(row.id, {
			start,
			end,
			amount: row.log_kind === 'amount' ? much : null
		});
		pastFrom = pastTo = pastAmount = '';
	}

	async function saveTitle(e: FocusEvent & { currentTarget: HTMLInputElement }) {
		const title = e.currentTarget.value.trim();
		if (!row) return;
		if (title && title !== row.title) await actions.updateItem(row.id, { title });
		else e.currentTarget.value = row.title;
	}

	async function remove() {
		if (!row) return;
		if (!confirm(`Delete "${row.title}" and its logs? This cannot be undone here.`)) return;
		await actions.deleteItem(row.id);
		await goto(resolve('/trackers/custom'), { reset: false });
	}
</script>

<svelte:head><title>Custom trackers · Dua Cerbo</title></svelte:head>

<PageHeader kicker={summaryText(views)} title="Custom trackers">
	<a class="btn" data-area="trackers" href={resolve('/trackers/custom/new')}>
		<PlusIcon />
		New tracker
	</a>
	<AreaViews area="trackers" current="custom" />
</PageHeader>

<Bar home="log" />

<div class="stack" data-area="trackers" data-sveltekit-reset="false">
	<Panel area="trackers" title="custom / 3 weeks">
		{#snippet meta()}<span>{summaryText(views).split(' · ').slice(1).join(' · ')}</span>{/snippet}
		{#if views.length}
			<TrackerGrid
				{views}
				{from}
				{today}
				{now}
				selectedId={selected?.row.id ?? null}
				{hrefFor}
				onlog={log}
			/>
		{:else if live.ready}
			<p class="empty">
				No trackers yet. A tracker is anything you log each time it happens. Type
				<span class="mono">/track water the ferns every 3 days</span> in the bar, or press New tracker.
			</p>
		{/if}
	</Panel>

	{#if selected && row && status}
		<div class="cols">
			<div class="col main">
				{#if isSpan}
					<Panel area="trackers" title="{row.title.toLowerCase()} / 7 days">
						{#snippet meta()}<span>
								{status.sinceText}{status.ofText ? ' ' + status.ofText : ''}
							</span>{/snippet}
						<div class="strips">
							<div class="strip-row axis mono" aria-hidden="true">
								<span class="day"></span>
								<div class="marks">
									{#each hourMarks as h (h)}
										<span style:left="{((h - hours[0]) / (hours[1] - hours[0])) * 100}%">
											{String(h).padStart(2, '0')}
										</span>
									{/each}
								</div>
								<span class="total">IN ALL</span>
							</div>
							{#each strips as d (d.day)}
								<div class="strip-row">
									<span class="day mono" class:today={d.day === today}>{shortDay(d.day)}</span>
									<div
										class="strip"
										role="img"
										aria-label="{shortDay(d.day)}: {count(d.count, 'time')}, {elapsedText(
											d.ms
										)} in all"
									>
										{#each d.blocks as b, i (i)}
											<span
												class="block"
												class:running={b.running}
												style:left="{b.left}%"
												style:width="{b.width}%"
											></span>
										{/each}
										{#if d.alertAt !== null}<span class="mark alert" style:left="{d.alertAt}%"
											></span>{/if}
										{#if d.nowAt !== null}<span class="mark now" style:left="{d.nowAt}%"
											></span>{/if}
									</div>
									<span class="total mono">{d.count ? elapsedText(d.ms) : '–'}</span>
								</div>
							{/each}
						</div>
						<div class="foot key">
							<span><span class="swatch block"></span>logged</span>
							<span><span class="swatch now"></span>now</span>
							<span><span class="swatch alert"></span>the next alert</span>
						</div>
					</Panel>
				{:else}
					<Panel area="trackers" title="{row.title.toLowerCase()} / the last waits">
						{#snippet meta()}<span>
								{status.sinceText}{status.ofText ? ' ' + status.ofText : ''}
							</span>{/snippet}
						{#if waitBars.rows.length}
							<div class="waits">
								{#each waitBars.rows as w (w.key)}
									<div class="wait-row">
										<span class="when mono" class:going={w.going}>{w.when}</span>
										<div class="wait-track" role="img" aria-label="{w.when}: {w.text}">
											<span class="waited" style:width="{w.ok}%"></span>
											<span class="over" style:left="{w.ok}%" style:width="{w.late}%"></span>
											{#if waitBars.limit !== null}
												<span class="limit" style:left="{waitBars.limit}%"></span>
											{/if}
										</div>
										<span class="mono text" class:late={w.over}>{w.text}</span>
									</div>
								{/each}
							</div>
							<div class="foot key">
								<span><span class="swatch block"></span>waited</span>
								<span><span class="swatch late"></span>late</span>
								{#if waitBars.limit !== null}
									<span><span class="swatch alert"></span>the alert, at {waitBars.limitText}</span>
								{/if}
							</div>
						{:else if recent.ready}
							<p class="empty">Nothing is logged yet. The first wait starts with the first log.</p>
						{/if}
					</Panel>
				{/if}
				<div class="strip-note">
					Faster, from any screen: type <span class="mono">/log {row.title.toLowerCase()}</span> in
					the bar. A time can follow, such as
					<span class="mono">{isSpan ? '12:50 to 14:25' : 'at 09:30'}</span>.
				</div>
			</div>

			<div class="col side">
				{#if editing}
					<TrackerAlertsEditor view={selected} doneHref={hrefFor(row.id)} />
				{:else}
					<Panel area="trackers" title="tracker / selected">
						{#snippet meta()}
							<span>
								{row.stopped_at
									? 'stopped'
									: status.due
										? 'needs you now'
										: status.nextText
											? `next ${status.nextText}`
											: 'no alert'}
							</span>
						{/snippet}
						<div class="detail">
							{#key row.id}
								<label class="sr-only" for="t-title">Name of the tracker</label>
								<input
									id="t-title"
									class="t-title serif"
									type="text"
									value={row.title}
									onblur={saveTitle}
									onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
								/>
							{/key}
							<div class="tiles">
								{#each tiles as t (t.cap)}
									<div>
										<div class="num serif">{t.value}</div>
										<div class="cap mono">{t.cap}</div>
									</div>
								{/each}
							</div>

							<div class="fields">
								<div class="mid">
									<label class="name mono" for="t-kind">LOGS</label>
									<select
										id="t-kind"
										value={row.log_kind}
										onchange={(e) =>
											actions.updateTracker(row.id, { logKind: e.currentTarget.value as LogKind })}
									>
										{#each LOG_KINDS as k (k.id)}<option value={k.id}>{k.label}</option>{/each}
									</select>
								</div>
								<div class="mid">
									<label class="name mono" for="t-verb">BUTTON</label>
									{#key row.id}
										<input
											id="t-verb"
											class="small"
											type="text"
											maxlength="24"
											placeholder={row.log_kind === 'span' ? 'Start' : 'Log it'}
											aria-describedby="t-verb-hint"
											value={row.verb ?? ''}
											onblur={(e) => actions.updateTracker(row.id, { verb: e.currentTarget.value })}
											onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
										/>
									{/key}
								</div>
								<p id="t-verb-hint" class="verb-hint">
									{row.log_kind === 'span'
										? 'The word on its button, such as "Start nap". While one runs it says "End nap".'
										: 'The word on its button, such as "Watered" or "Fed".'}
								</p>
								{#if row.log_kind === 'amount'}
									<div class="mid">
										<label class="name mono" for="t-unit">UNIT</label>
										{#key row.id}
											<input
												id="t-unit"
												class="small"
												type="text"
												placeholder="ml, pages"
												value={row.unit ?? ''}
												onblur={(e) =>
													actions.updateTracker(row.id, { unit: e.currentTarget.value })}
											/>
										{/key}
									</div>
								{/if}
								<div>
									<span class="name mono">{selected.alerts.length === 1 ? 'ALERT' : 'ALERTS'}</span>
									<span>
										{#each selected.alerts as a (a.id)}
											{alertText(a, row.log_kind)}.<br />
										{:else}
											None. It only counts.<br />
										{/each}
										<a href="{hrefFor(row.id)}&alerts=1">Change the alerts</a>
									</span>
								</div>
								<div>
									<span class="name mono">QUIET</span>
									<span>
										{row.quiet_from && row.quiet_to
											? `No alerts from ${row.quiet_from} to ${row.quiet_to}`
											: 'No quiet hours'}
									</span>
								</div>
								<div class="mid">
									<label class="name mono" for="t-tags">TAGS</label>
									{#key row.id}
										<input
											id="t-tags"
											class="small mono tags"
											type="text"
											placeholder="#tag"
											autocapitalize="off"
											value={selected.tags.map((t) => '#' + t).join(' ')}
											onblur={(e) =>
												actions.updateItem(row.id, { tags: parseTags(e.currentTarget.value) })}
										/>
									{/key}
								</div>
								<div class="mid">
									<span class="name mono">SHARED</span><ShareLabel
										itemId={row.id}
										title={row.title}
									/>
								</div>
							</div>

							<div class="sub mono">TODAY</div>
							{#each todayLogs as l (l.id)}
								<div class="log">
									<span class="mono">{logText(l)}</span>
									<span class="mono len">{logLength(l)}</span>
									<button
										type="button"
										class="x"
										aria-label="Take away the log of {logText(l)}"
										onclick={() => actions.removeLog(l.id, row.id)}
									>
										<XIcon />
									</button>
								</div>
							{:else}
								<p class="nothing">Nothing is logged today.</p>
							{/each}

							{#if !row.stopped_at}
								{#if row.log_kind === 'amount'}
									<form class="buttons" onsubmit={logAmount}>
										<label class="sr-only" for="t-amount">How much</label>
										<input
											id="t-amount"
											class="small"
											type="text"
											inputmode="decimal"
											placeholder={row.unit ? `How much, in ${row.unit}` : 'How much'}
											bind:value={amount}
										/>
										<button type="submit" class="btn solid" disabled={amountNumber === null}>
											{logLabel}
										</button>
									</form>
								{/if}
								<div class="buttons">
									{#if row.log_kind !== 'amount'}
										<button type="button" class="btn solid" onclick={() => log(selected)}>
											{logLabel}
										</button>
									{/if}
									{#if status.due}
										<button type="button" class="btn" onclick={later}>
											{laterIsTomorrow ? 'Ask me tomorrow' : 'Ask me in 15 minutes'}
										</button>
									{/if}
								</div>
							{/if}

							<details class="past">
								<summary>Add a time that was not now</summary>
								<form onsubmit={addPast}>
									<div class="q-pills">
										<label class="q-pill">
											<span class="q-k">DAY</span>
											<input type="date" max={today} bind:value={pastDay} />
										</label>
										<label class="q-pill">
											<span class="q-k">{isSpan ? 'FROM' : 'AT'}</span>
											<input type="time" bind:value={pastFrom} />
										</label>
										{#if isSpan}
											<label class="q-pill">
												<span class="q-k">TO</span>
												<input type="time" bind:value={pastTo} />
											</label>
										{/if}
										{#if row.log_kind === 'amount'}
											<label class="q-pill">
												<span class="q-k">AMOUNT</span>
												<input
													class="short"
													type="text"
													inputmode="decimal"
													bind:value={pastAmount}
												/>
											</label>
										{/if}
									</div>
									{#if pastWrong}<p class="wrong" role="alert">{pastWrong}</p>{/if}
									<p class="hint">Without a day, it is today.</p>
									<button type="submit" class="btn">Add it</button>
								</form>
							</details>

							<div class="buttons end">
								<button
									type="button"
									class="btn quiet"
									onclick={() => actions.updateTracker(row.id, { stopped: !row.stopped_at })}
								>
									{row.stopped_at ? 'Start this tracker again' : 'Stop this tracker'}
								</button>
								<button type="button" class="btn quiet" onclick={remove}>Delete</button>
							</div>
						</div>
					</Panel>
				{/if}
			</div>
		</div>
	{/if}
</div>

<style>
	.stack {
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
	.empty .mono,
	.strip-note .mono {
		font-size: 12px;
		color: var(--ink);
	}

	/* The seven days of a span tracker. */
	.strips {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 12px 14px 14px;
	}
	.strip-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.day {
		flex: 0 0 52px;
		font-size: 12px;
		color: var(--muted);
	}
	.day.today {
		color: var(--ink);
		font-weight: 600;
	}
	.total {
		flex: 0 0 64px;
		text-align: right;
		font-size: 12px;
	}
	.axis {
		font-size: 11px;
		color: var(--muted);
	}
	.marks {
		position: relative;
		flex: 1;
		height: 16px;
	}
	.marks span {
		position: absolute;
		transform: translateX(-50%);
	}
	.marks span:first-child {
		transform: none;
	}
	.marks span:last-child {
		transform: translateX(-100%);
	}
	.strip {
		position: relative;
		flex: 1;
		height: 22px;
		border-radius: 4px;
		background: var(--neutral-tint);
		overflow: hidden;
	}
	.block {
		position: absolute;
		top: 0;
		bottom: 0;
		min-width: 2px;
		border-radius: 3px;
		background: var(--trackers);
	}
	.block.running {
		background: repeating-linear-gradient(
			90deg,
			var(--trackers) 0 6px,
			var(--trackers-soft) 6px 9px
		);
	}
	.mark {
		position: absolute;
		top: 0;
		bottom: 0;
		width: 0;
	}
	.mark.now {
		border-left: 2px solid var(--ink);
	}
	.mark.alert {
		border-left: 2px dashed var(--journal);
	}
	.foot {
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
		font-size: 13px;
	}
	.key {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 18px;
	}
	.key > span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.swatch {
		position: static;
		display: inline-block;
		width: 14px;
		height: 14px;
		border-radius: 3px;
	}
	.swatch.now {
		width: 0;
		border-left: 2px solid var(--ink);
		border-radius: 0;
	}
	.swatch.alert {
		width: 0;
		border-left: 2px dashed var(--journal);
		border-radius: 0;
	}
	.swatch.late {
		background: var(--journal);
	}

	/* The waits of a tracker that is logged at a moment. */
	.waits {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 14px;
	}
	.wait-row {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.when {
		flex: 0 0 96px;
		font-size: 12px;
		color: var(--muted);
	}
	.when.going {
		color: var(--ink);
		font-weight: 600;
	}
	.wait-track {
		position: relative;
		flex: 1;
		height: 14px;
		border-radius: 4px;
		background: var(--neutral-tint);
		overflow: hidden;
	}
	.wait-track span {
		position: absolute;
		top: 0;
		bottom: 0;
	}
	.waited {
		left: 0;
		background: var(--trackers);
	}
	.over {
		background: var(--journal);
	}
	.limit {
		width: 0;
		border-left: 2px dashed var(--ink);
	}
	.text {
		flex: 0 0 130px;
		font-size: 12px;
	}
	.text.late {
		color: var(--journal-dark);
	}
	.strip-note {
		padding: 12px 14px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}

	/* The selected tracker. */
	.detail {
		padding: 16px;
	}
	.t-title {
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
	.t-title:hover,
	.t-title:focus {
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
	select,
	.small {
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.small {
		flex: 1;
		min-width: 0;
	}
	.verb-hint {
		margin: -4px 0 0 94px;
		font-size: 12px;
		color: var(--muted);
	}
	.small.tags {
		font-size: 13px;
		color: var(--tags-mid);
	}
	.sub {
		margin-top: 16px;
		padding-top: 12px;
		border-top: 1px solid var(--line-3);
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.log {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 40px;
		font-size: 13px;
	}
	.log .len {
		margin-left: auto;
		font-size: 12px;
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
	.x:hover,
	.x:focus-visible {
		color: var(--ink);
		background: var(--line-3);
	}
	.nothing {
		margin-top: 8px;
		color: var(--ink-2);
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 16px;
	}
	.buttons.end {
		padding-top: 14px;
		border-top: 1px solid var(--line-3);
	}
	.past {
		margin-top: 16px;
	}
	.past summary {
		display: inline-flex;
		align-items: center;
		min-height: 40px;
		color: var(--trackers-dark);
		text-decoration: underline;
		cursor: pointer;
	}
	.past .q-pills {
		margin-top: 8px;
	}
	.past .short {
		width: 72px;
	}
	.past .btn {
		margin-top: 10px;
	}
	.hint {
		margin-top: 8px;
		font-size: 13px;
		color: var(--muted);
	}
	.wrong {
		margin-top: 8px;
		color: var(--journal-dark);
	}
	@media (max-width: 560px) {
		.text {
			flex-basis: 96px;
		}
	}
</style>
