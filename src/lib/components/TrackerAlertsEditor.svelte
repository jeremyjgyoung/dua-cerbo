<script lang="ts">
	// The alerts of one tracker: when they come, the quiet hours, where they show, what they say.
	// Each field saves when it is left, as the other detail panels do.
	import { actions } from '#lib/actions.js';
	import { DAY_MIN, MORNING, parseWait, waitText } from '#lib/data/tracker-words.js';
	import {
		afterAlert,
		alertDue,
		inDays,
		outOfQuiet,
		type AlertRow,
		type TrackerView
	} from '#lib/data/trackers.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { clockTime, dateText, toDay } from '#lib/utils/dates.js';
	import { count } from '#lib/utils/words.js';
	import Panel from './Panel.svelte';

	let { view, doneHref }: { view: TrackerView; doneHref: string } = $props();

	const row = $derived(view.row);
	const isSpan = $derived(row.log_kind === 'span');
	/** The alert whose length could not be read, and what was typed. */
	let wrong = $state<string | null>(null);

	// A browser asks the person once. What they answered is not reactive, so it is read again after asking.
	const canNotify = typeof Notification !== 'undefined';
	let permission = $state(canNotify ? Notification.permission : 'denied');
	async function allow() {
		permission = await Notification.requestPermission();
	}

	/** When one alert comes next, as words. */
	function nextOf(a: AlertRow): string {
		const raw = alertDue(a, view.facts, clock.now);
		if (raw === null) {
			if (a.kind === 'running') return 'nothing is running';
			return view.facts.running ? 'it is running now' : 'starts with the first log';
		}
		const at = outOfQuiet(raw, row.quiet_from, row.quiet_to);
		const day = toDay(new Date(at));
		const when = day === clock.today ? 'today' : dateText(day);
		return at <= clock.now
			? `due since ${when} ${clockTime(at)}`
			: `next: ${when} ${clockTime(at)}`;
	}

	async function saveWait(a: AlertRow, e: Event & { currentTarget: HTMLInputElement }) {
		const min = parseWait(e.currentTarget.value);
		if (min === null) {
			wrong = a.id;
			return;
		}
		wrong = null;
		// A wait in whole days comes in the morning of its day. A shorter one has no time of day.
		await actions.updateAlert(a.id, row.id, {
			minutes: min,
			atTime: a.kind === 'after' ? afterAlert(min, a.at_time).atTime : a.at_time
		});
		e.currentTarget.value = waitText(min);
	}

	async function saveAgain(a: AlertRow, text: string, on: boolean) {
		const min = on ? (parseWait(text) ?? 15) : null;
		await actions.updateAlert(a.id, row.id, { againMin: min });
	}

	const message = $derived.by(() => {
		const a = view.alerts[0];
		if (!a) return 'Add an alert to see what it says.';
		if (a.kind === 'running') return `It has run for ${waitText(a.minutes ?? 0)}.`;
		if (a.kind === 'at') return 'Not logged yet today.';
		return `${waitText(a.minutes ?? 0)} since the last time. It is time again.`;
	});
	const uid = $props.id();
</script>

<Panel area="trackers" title="alerts / {row.title.toLowerCase()}">
	{#snippet meta()}
		<span>{count(view.alerts.length, 'alert')}</span>
		<a href={doneHref}>Done</a>
	{/snippet}
	<div class="body">
		<div class="group">
			<div class="k mono">WHEN</div>
			{#each view.alerts as a (a.id)}
				<div class="rule">
					<div class="words">
						{#if a.kind === 'after'}
							<span>Alert me</span>
							<input
								class="wait"
								type="text"
								aria-label="How long after"
								value={waitText(a.minutes ?? 0)}
								onchange={(e) => saveWait(a, e)}
							/>
							<span>after</span>
							{#if isSpan}
								<select
									aria-label="Counted from"
									value={a.from_start ? 'start' : 'end'}
									onchange={(e) =>
										actions.updateAlert(a.id, row.id, {
											fromStart: e.currentTarget.value === 'start'
										})}
								>
									<option value="end">it ends</option>
									<option value="start">it starts</option>
								</select>
							{:else}
								<span>the last time</span>
							{/if}
							{#if inDays(a)}
								<span>at</span>
								<input
									type="time"
									aria-label="Time of day"
									value={a.at_time ?? MORNING}
									onchange={(e) =>
										actions.updateAlert(a.id, row.id, { atTime: e.currentTarget.value || null })}
								/>
							{/if}
						{:else if a.kind === 'running'}
							<span>Alert me when it runs longer than</span>
							<input
								class="wait"
								type="text"
								aria-label="How long it may run"
								value={waitText(a.minutes ?? 0)}
								onchange={(e) => saveWait(a, e)}
							/>
						{:else}
							<span>Alert me at</span>
							<input
								type="time"
								aria-label="Time of day"
								value={a.at_time ?? MORNING}
								onchange={(e) =>
									actions.updateAlert(a.id, row.id, { atTime: e.currentTarget.value || MORNING })}
							/>
							<span>on a day with no log yet</span>
						{/if}
						<button
							type="button"
							class="x"
							aria-label="Remove this alert"
							onclick={() => actions.removeAlert(a.id, row.id)}
						>
							<svg
								aria-hidden="true"
								width="14"
								height="14"
								viewBox="0 0 16 16"
								fill="none"
								stroke="currentColor"
								stroke-width="1.6"
								stroke-linecap="round"
							>
								<path d="M4 4l8 8M12 4l-8 8" />
							</svg>
						</button>
					</div>
					{#if wrong === a.id}
						<p class="wrong" role="alert">
							That is not a length of time. Type one such as 3 days, 1h 45m or 90 min.
						</p>
					{/if}
					{#if a.kind !== 'running'}
						<div class="words">
							<input
								id="{uid}-again-{a.id}"
								type="checkbox"
								checked={a.again_min !== null}
								onchange={(e) => saveAgain(a, '', e.currentTarget.checked)}
							/>
							<label for="{uid}-again-{a.id}">Again every</label>
							<input
								class="wait short"
								type="text"
								aria-label="How often again"
								value={waitText(a.again_min ?? 15)}
								disabled={a.again_min === null}
								onchange={(e) => saveAgain(a, e.currentTarget.value, true)}
							/>
							<span>until it is logged</span>
						</div>
					{/if}
					<div class="when mono" class:off={alertDue(a, view.facts, clock.now) === null}>
						{nextOf(a)}
					</div>
				</div>
			{:else}
				<p class="none">This tracker has no alert. It only counts.</p>
			{/each}
			<div class="add">
				<span>Add an alert:</span>
				<button
					type="button"
					class="btn quiet"
					onclick={() => actions.addAlert(row.id, afterAlert(isSpan ? 120 : DAY_MIN))}
				>
					After the last time
				</button>
				{#if isSpan}
					<button
						type="button"
						class="btn quiet"
						onclick={() => actions.addAlert(row.id, { kind: 'running', minutes: 120 })}
					>
						While it runs
					</button>
				{/if}
				<button
					type="button"
					class="btn quiet"
					onclick={() => actions.addAlert(row.id, { kind: 'at', atTime: MORNING })}
				>
					At a time of day
				</button>
			</div>
		</div>

		<div class="group line">
			<div class="k mono">QUIET HOURS</div>
			<div class="words">
				<span>No alerts from</span>
				<input
					type="time"
					aria-label="Quiet hours start"
					value={row.quiet_from ?? ''}
					onchange={(e) =>
						actions.updateTracker(row.id, {
							quietFrom: e.currentTarget.value || null,
							quietTo: row.quiet_to ?? '07:00'
						})}
				/>
				<span>to</span>
				<input
					type="time"
					aria-label="Quiet hours end"
					value={row.quiet_to ?? ''}
					onchange={(e) =>
						actions.updateTracker(row.id, {
							quietTo: e.currentTarget.value || null,
							quietFrom: row.quiet_from ?? '19:00'
						})}
				/>
				{#if row.quiet_from && row.quiet_to}
					<button
						type="button"
						class="btn quiet"
						onclick={() => actions.updateTracker(row.id, { quietFrom: null, quietTo: null })}
					>
						No quiet hours
					</button>
				{/if}
			</div>
			<p class="note">
				{#if row.quiet_from && row.quiet_to}
					An alert that falls in quiet hours waits until {row.quiet_to}.
				{:else}
					No quiet hours are set. An alert can come at any time.
				{/if}
			</p>
		</div>

		<div class="group line">
			<div class="k mono">WHERE IT SHOWS</div>
			<div class="opt">
				<input
					id="{uid}-today"
					type="checkbox"
					checked={row.show_today === 1}
					onchange={(e) => actions.updateTracker(row.id, { showToday: e.currentTarget.checked })}
				/>
				<label for="{uid}-today">At the top of Today</label>
			</div>
			<div class="opt">
				<input
					id="{uid}-device"
					type="checkbox"
					checked={row.notify === 1}
					disabled={!canNotify}
					onchange={(e) => actions.updateTracker(row.id, { notify: e.currentTarget.checked })}
				/>
				<label for="{uid}-device">As a notification on this device</label>
			</div>
			{#if !canNotify}
				<p class="notice">This browser cannot show notifications.</p>
			{:else if row.notify === 1 && permission === 'default'}
				<div class="notice">
					<span>This browser has not allowed notifications yet.</span>
					<button type="button" class="btn" onclick={allow}>Allow notifications</button>
				</div>
			{:else if row.notify === 1 && permission === 'denied'}
				<p class="notice">
					Notifications are blocked for this site. Allow them in the browser's settings for this
					page, then come back.
				</p>
			{/if}
		</div>

		<div class="group line">
			<div class="k mono">WHAT IT SAYS</div>
			<div class="says">
				<div class="from mono"><span class="square" aria-hidden="true"></span>Dua Cerbo</div>
				<div class="title">{row.title}</div>
				<div class="text">{message}</div>
			</div>
		</div>

		<div class="later">
			<strong>Later:</strong> alerts while Dua Cerbo is closed, and on your other devices. Both need an
			account.
		</div>
	</div>
</Panel>

<style>
	.body {
		display: flex;
		flex-direction: column;
		gap: 16px;
		padding: 16px;
	}
	.group {
		display: flex;
		flex-direction: column;
		gap: 8px;
	}
	.group.line {
		padding-top: 14px;
		border-top: 1px solid var(--line-3);
	}
	.k {
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.rule {
		display: flex;
		flex-direction: column;
		gap: 8px;
		padding: 12px;
		border: 1px solid var(--line-2);
		border-radius: var(--radius-s);
	}
	.words {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
	}
	input[type='text'],
	input[type='time'],
	select {
		min-height: 40px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		font-weight: 500;
	}
	.wait {
		width: 92px;
		text-align: center;
	}
	.wait.short {
		width: 68px;
	}
	input:disabled {
		color: var(--muted);
		background: var(--ground);
	}
	input[type='checkbox'] {
		width: 18px;
		height: 18px;
		margin: 0;
		accent-color: var(--trackers);
	}
	.x {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 40px;
		min-height: 40px;
		margin-left: auto;
		padding: 0;
		border: 0;
		border-radius: var(--radius-s);
		background: transparent;
		color: var(--muted);
	}
	.x:hover {
		background: var(--line-3);
		color: var(--ink);
	}
	.when {
		font-size: 12px;
		color: var(--calendar-dark);
	}
	.when.off {
		color: var(--muted);
	}
	.wrong {
		color: var(--journal-dark);
	}
	.none,
	.note {
		font-size: 13px;
		color: var(--ink-2);
	}
	.add {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 8px;
		color: var(--ink-2);
	}
	.opt {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 40px;
	}
	.notice {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		padding: 10px 12px;
		border: 1px solid var(--journal);
		border-radius: var(--radius-s);
		background: var(--journal-tint);
		color: var(--journal-dark);
	}
	.notice span {
		flex: 1 1 200px;
	}
	.notice .btn {
		border-color: var(--journal-dark);
		color: var(--journal-dark);
	}
	.says {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--ground);
	}
	.from {
		display: flex;
		align-items: center;
		gap: 8px;
		font-size: 11px;
		color: var(--muted);
	}
	.square {
		width: 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--trackers);
	}
	.title {
		font-weight: 600;
	}
	.text {
		color: var(--ink-2);
	}
	.later {
		padding: 10px 12px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-s);
		color: var(--ink-2);
	}
</style>
