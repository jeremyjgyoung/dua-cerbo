<script lang="ts">
	// One event, beside the calendar: its name, day, time, length and tags can be changed here,
	// and it can be deleted. Use inside {#key id} so each event gets fresh fields.
	import { actions } from '#lib/actions.js';
	import Panel from '#lib/components/Panel.svelte';
	import { EVENT_SQL, EVENT_TABLES, type EventRow } from '#lib/data/calendar.js';
	import { parseTags } from '#lib/data/items.js';
	import { splitWords } from '#lib/data/refs.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { durationText, fromMinutes, longDay, toMinutes } from '#lib/utils/dates.js';

	let {
		id,
		onclose,
		ondeleted
	}: {
		id: string;
		/** Called with the day of the event, so the calendar can stay on its week. */
		onclose: (day: string | null) => void;
		ondeleted: () => void;
	} = $props();

	const found = liveQuery<EventRow>(EVENT_SQL, () => [id], EVENT_TABLES);
	const event = $derived(found.rows[0]);

	const whenLine = $derived.by(() => {
		if (!event) return '';
		if (!event.time) return `${longDay(event.day)}, all day`;
		const end = fromMinutes(
			Math.min(24 * 60 - 1, toMinutes(event.time) + (event.duration_min ?? 60))
		);
		return `${longDay(event.day)}, ${event.time} to ${end}`;
	});

	const blurOnEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
	};
	function saveTitle(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value && value !== event.title) void actions.updateEvent(id, { title: value });
	}
	function saveDay(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value;
		// An event always has a day: an emptied field is put back.
		if (!value) (e.currentTarget as HTMLInputElement).value = event.day;
		else if (value !== event.day) void actions.updateEvent(id, { day: value });
	}
	function saveTime(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value || null;
		if (value !== event.time) void actions.updateEvent(id, { time: value });
	}
	function saveLength(e: Event) {
		const text = (e.currentTarget as HTMLInputElement).value;
		const value = text === '' ? null : Number(text);
		if (value !== null && !(value > 0)) return;
		if (value !== event.duration_min) void actions.updateEvent(id, { duration_min: value });
	}
	function saveTags(e: Event) {
		const tags = parseTags((e.currentTarget as HTMLInputElement).value);
		if (tags.join(' ') !== splitWords(event.tags).sort().join(' '))
			void actions.updateEvent(id, { tags });
	}
	async function remove() {
		if (!confirm(`Delete the event "${event.title}"?`)) return;
		await actions.deleteItem(id);
		ondeleted();
	}
</script>

<Panel area="calendar" title="event / selected">
	{#snippet meta()}<span>{event ? (event.time ? 'at a time' : 'all day') : ''}</span>{/snippet}
	{#if event}
		<div class="detail">
			<label class="sr-only" for="ev-title">Name of the event</label>
			<input
				id="ev-title"
				class="title serif"
				type="text"
				value={event.title}
				onblur={saveTitle}
				onkeydown={blurOnEnter}
			/>
			<p class="when">{whenLine}</p>

			<div class="fields">
				<div class="field">
					<label class="k mono" for="ev-day">DAY</label>
					<input id="ev-day" type="date" value={event.day} onchange={saveDay} />
				</div>
				<div class="field">
					<label class="k mono" for="ev-time">TIME</label>
					<input id="ev-time" type="time" value={event.time ?? ''} onchange={saveTime} />
					{#if event.time}
						<button
							type="button"
							class="link"
							onclick={() => actions.updateEvent(id, { time: null })}
						>
							Make it all day
						</button>
					{:else}
						<span class="note mono">no time: all day</span>
					{/if}
				</div>
				{#if event.time}
					<div class="field">
						<label class="k mono" for="ev-length">LENGTH</label>
						<input
							id="ev-length"
							class="short"
							type="number"
							min="5"
							max="1440"
							step="5"
							placeholder="60"
							value={event.duration_min ?? ''}
							onchange={saveLength}
						/>
						<span class="note mono">
							min{event.duration_min ? ` · ${durationText(event.duration_min)}` : ' · an hour'}
						</span>
					</div>
				{/if}
				<div class="field">
					<label class="k mono" for="ev-tags">TAGS</label>
					<input
						id="ev-tags"
						class="wide mono"
						type="text"
						placeholder="#work"
						autocomplete="off"
						autocapitalize="off"
						value={splitWords(event.tags)
							.map((t) => '#' + t)
							.join(' ')}
						onblur={saveTags}
						onkeydown={blurOnEnter}
					/>
				</div>
			</div>

			<div class="buttons" data-area="calendar">
				<button type="button" class="btn solid" onclick={() => onclose(event.day)}>Done</button>
				<button type="button" class="btn quiet" onclick={remove}>Delete</button>
			</div>
		</div>
	{:else if found.ready}
		<p class="empty">
			That event is gone: it was deleted.
			<button type="button" class="link" onclick={() => onclose(null)}>Close</button>
		</p>
	{/if}
</Panel>

<style>
	.detail {
		padding: 16px;
	}
	.title {
		display: block;
		width: 100%;
		min-height: 40px;
		padding: 0 0 4px;
		border: 0;
		border-bottom: 2px solid var(--calendar);
		border-radius: 0;
		background: transparent;
		font-size: 22px;
		font-weight: 600;
	}
	.when {
		margin-top: 6px;
		color: var(--ink-2);
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 8px;
		margin-top: 14px;
	}
	.field {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 10px;
		min-height: 36px;
	}
	.k {
		flex: 0 0 60px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.field input {
		min-width: 0;
		min-height: 36px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.field input.short {
		width: 84px;
	}
	.field input.wide {
		flex: 1;
		font-size: 12px;
	}
	.note {
		font-size: 12px;
		color: var(--muted);
	}
	.link {
		min-height: 32px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--calendar-dark);
		font: inherit;
		text-decoration: underline;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 16px;
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
</style>
