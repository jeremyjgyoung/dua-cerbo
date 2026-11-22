<script lang="ts">
	// The journal entry for one day, written as a reflection on the day.
	// The date is the heading. Under it is what the app already knows about the day,
	// so you do not have to list it. Then one question and a plain place to write.
	// Use inside {#key day} so each day gets a fresh editor.
	import { actions } from '#lib/actions.js';
	import {
		DAY_SUMMARY_SQL,
		DAY_SUMMARY_TABLES,
		ENTRY_SQL,
		JOURNAL_TABLES,
		QUESTIONS,
		daySummaryParams,
		wordCount,
		type DaySummary,
		type EntryRow
	} from '#lib/data/journal.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clockTime, longDay, type Day, durationText } from '#lib/utils/dates.js';

	let { day, large = false }: { day: Day; large?: boolean } = $props();

	const entry = liveQuery<EntryRow>(ENTRY_SQL, () => [day], JOURNAL_TABLES);
	const summary = liveQuery<DaySummary>(
		DAY_SUMMARY_SQL,
		() => daySummaryParams(day),
		DAY_SUMMARY_TABLES
	);

	let draft = $state('');
	let question = $state(0);
	let editing = false;
	let timer: ReturnType<typeof setTimeout> | null = null;

	$effect(() => {
		// Show what is stored, unless the person is typing right now.
		const stored = entry.rows[0]?.body ?? '';
		if (!editing) draft = stored;
	});

	function save() {
		if (timer) clearTimeout(timer);
		timer = null;
		return actions.saveJournal(day, draft);
	}
	function oninput(e: Event) {
		editing = true;
		draft = (e.currentTarget as HTMLTextAreaElement).value;
		if (timer) clearTimeout(timer);
		timer = setTimeout(() => void save(), 700);
	}
	async function onblur() {
		await save();
		editing = false;
	}

	const facts = $derived.by(() => {
		const s = summary.rows[0];
		if (!s) return [];
		const out: { area: string; text: string }[] = [];
		if (s.todos_done || s.todos_planned) {
			out.push({
				area: 'tasks',
				text: s.todos_planned
					? `${s.todos_done} of ${Math.max(s.todos_planned, s.todos_done)} to-dos done`
					: `${s.todos_done} to-dos done`
			});
		}
		if (s.tracked_ms >= 60_000)
			out.push({
				area: 'tasks',
				text: `${durationText(Math.floor(s.tracked_ms / 60_000))} tracked`
			});
		if (s.habits_done)
			out.push({
				area: 'tasks',
				text: `${s.habits_done} ${s.habits_done === 1 ? 'habit' : 'habits'}`
			});
		if (s.events)
			out.push({ area: 'calendar', text: `${s.events} ${s.events === 1 ? 'event' : 'events'}` });
		if (s.saved) out.push({ area: 'saved', text: `${s.saved} saved` });
		return out;
	});
	const savedAt = $derived(entry.rows[0] ? clockTime(entry.rows[0].updated_at) : null);

	/** An entry with no text is no entry: the day is no longer marked, and it is in no list. */
	async function remove() {
		if (!confirm(`Delete the entry for ${longDay(day)}? Its text is lost.`)) return;
		if (timer) clearTimeout(timer);
		timer = null;
		editing = false;
		draft = '';
		await actions.saveJournal(day, '');
	}
</script>

<div class="entry" class:large>
	<h2 class="serif">{longDay(day)}</h2>

	<div class="facts mono" role="group" aria-label="The day, captured for you">
		{#each facts as f (f.text)}
			<span data-area={f.area}><span class="square" aria-hidden="true"></span>{f.text}</span>
		{:else}
			<span class="none">nothing recorded for this day yet</span>
		{/each}
	</div>

	<div class="ask">
		<label for="entry-text" class="serif">{QUESTIONS[question % QUESTIONS.length]}</label>
		<button type="button" class="other" onclick={() => (question += 1)}>another question</button>
	</div>
	<textarea
		id="entry-text"
		class="serif"
		rows={large ? 10 : 8}
		placeholder="Write about the day"
		value={draft}
		{oninput}
		{onblur}></textarea>

	<div class="foot mono">
		<span>{wordCount(draft)} {wordCount(draft) === 1 ? 'word' : 'words'}</span>
		<span>{savedAt ? `saved ${savedAt}` : 'saved as you type'}</span>
		{#if entry.rows[0]?.body}
			<button type="button" class="delete" onclick={remove}>Delete this entry</button>
		{/if}
	</div>
</div>

<style>
	.delete {
		margin-left: auto;
		padding: 0;
		border: 0;
		background: none;
		color: var(--muted);
		font: inherit;
		text-decoration: underline;
	}
	.delete:hover {
		color: var(--ink);
	}
	.entry {
		padding: 20px 20px 16px;
	}
	.entry.large {
		padding: 32px 36px 20px;
	}
	h2 {
		font-size: 26px;
		line-height: 1.15;
		font-weight: 600;
		letter-spacing: -0.01em;
	}
	.large h2 {
		font-size: 34px;
	}
	.facts {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 16px;
		margin-top: 10px;
		font-size: 12px;
		color: var(--ink-2);
	}
	.facts span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.facts .square {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--a);
	}
	.none {
		color: var(--muted);
	}
	.ask {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 4px 16px;
		margin-top: 24px;
	}
	.large .ask {
		margin-top: 36px;
	}
	.ask label {
		font-style: italic;
		font-size: 20px;
		color: var(--ink-2);
	}
	.other {
		min-height: 32px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--journal-dark);
		font-size: 13px;
		text-decoration: underline;
	}
	textarea {
		display: block;
		width: 100%;
		margin-top: 10px;
		padding: 0;
		border: 0;
		background: transparent;
		font-size: 18px;
		line-height: 1.65;
		resize: vertical;
		outline: none;
	}
	.large textarea {
		font-size: 19px;
	}
	.foot {
		display: flex;
		justify-content: space-between;
		gap: 12px;
		margin-top: 12px;
		padding-top: 12px;
		border-top: 1px solid var(--line-3);
		font-size: 12px;
		color: var(--muted);
	}
</style>
