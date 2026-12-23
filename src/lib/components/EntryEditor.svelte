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
	import {
		PHOTOS_SQL,
		PHOTO_TABLES,
		photoBytes,
		photoText,
		type PhotoRow
	} from '#lib/data/photos.js';
	import { db } from '#lib/db/index.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { shrink } from '#lib/journal/shrink.js';
	import { clockTime, longDay, type Day, durationText } from '#lib/utils/dates.js';
	import { onDestroy } from 'svelte';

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

	// ---- the photos of the day ----
	const photos = liveQuery<PhotoRow>(PHOTOS_SQL, () => [day], PHOTO_TABLES);
	/** A photo's ID to the address the browser shows it from. Made when the photo is first seen. */
	let urls = $state.raw<Record<string, string>>({});
	// Only this component reads it, and `urls` is what the screen follows, so a plain map is enough.
	// eslint-disable-next-line svelte/prefer-svelte-reactivity
	const made = new Map<string, string>();
	/** The photo that is shown large, or null. */
	let shown = $state<string | null>(null);
	let adding = $state(0);
	let problem = $state('');

	$effect(() => {
		const rows = photos.rows;
		const here = new Set(rows.map((p) => p.id));
		for (const [id, url] of made) {
			if (here.has(id)) continue;
			URL.revokeObjectURL(url);
			made.delete(id);
		}
		void (async () => {
			for (const p of rows) {
				if (made.has(p.id)) continue;
				const got = await photoBytes(db(), p.id);
				if (!got || made.has(p.id)) continue;
				made.set(p.id, URL.createObjectURL(new Blob([got.bytes as BlobPart], { type: got.mime })));
			}
			urls = Object.fromEntries(made);
		})();
	});
	onDestroy(() => {
		for (const url of made.values()) URL.revokeObjectURL(url);
	});

	async function addPhotos(files: Iterable<File>) {
		const pictures = [...files].filter((f) => f.type.startsWith('image/'));
		if (!pictures.length) return;
		problem = '';
		adding += pictures.length;
		let failed = 0;
		for (const file of pictures) {
			const small = await shrink(file);
			if (!small || !(await actions.addPhoto(day, small))) failed++;
			adding--;
		}
		if (failed) {
			problem =
				failed === 1
					? 'One file could not be read as a picture, so it was not added.'
					: `${failed} files could not be read as pictures, so they were not added.`;
		}
	}
	function pick(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		void addPhotos(input.files ?? []);
		input.value = '';
	}
	function onpaste(e: ClipboardEvent) {
		const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
		if (!files.length) return;
		e.preventDefault();
		void addPhotos(files);
	}
	function ondrop(e: DragEvent) {
		if (!e.dataTransfer?.files.length) return;
		e.preventDefault();
		void addPhotos(e.dataTransfer.files);
	}
	function removePhoto(p: PhotoRow, n: number) {
		if (!confirm(`Remove photo ${n} from ${longDay(day)}? It is not kept anywhere.`)) return;
		if (shown === p.id) shown = null;
		void actions.removePhoto(p.id);
	}

	function closeOnEsc(e: KeyboardEvent) {
		if (e.key === 'Escape' && shown) shown = null;
	}

	const hasEntry = $derived(!!entry.rows[0]?.body || photos.rows.length > 0);

	/** An entry with no text and no photo is no entry: the day is no longer marked, and it is in no list. */
	async function remove() {
		const n = photos.rows.length;
		const what = n
			? `Its text and its ${photoText(n).replace(/^1 /, '')} are lost.`
			: 'Its text is lost.';
		if (!confirm(`Delete the entry for ${longDay(day)}? ${what}`)) return;
		if (timer) clearTimeout(timer);
		timer = null;
		editing = false;
		draft = '';
		shown = null;
		await actions.clearEntry(day);
	}
</script>

<svelte:window onkeydown={closeOnEsc} />

<div
	class="entry"
	class:large
	role="group"
	aria-label={`The entry for ${longDay(day)}`}
	ondragover={(e) => e.preventDefault()}
	{ondrop}
>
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
		{onblur}
		{onpaste}></textarea>

	<div class="photos" role="group" aria-label="Photos of the day">
		{#each photos.rows as p, i (p.id)}
			<div class="photo">
				<button
					type="button"
					class="shot"
					aria-label={`Open photo ${i + 1}`}
					onclick={() => (shown = p.id)}
				>
					{#if urls[p.id]}
						<img
							src={urls[p.id]}
							alt={`Photo ${i + 1} of ${longDay(day)}`}
							width={p.width}
							height={p.height}
						/>
					{/if}
				</button>
				<button
					type="button"
					class="off"
					aria-label={`Remove photo ${i + 1}`}
					onclick={() => removePhoto(p, i + 1)}
				>
					×
				</button>
			</div>
		{/each}
		<label class="add mono">
			<input type="file" accept="image/*" multiple class="sr-only" onchange={pick} />
			{adding ? `adding ${photoText(adding)}…` : '+ add photos'}
		</label>
	</div>
	{#if problem}<p class="problem" role="alert">{problem}</p>{/if}

	<div class="foot mono">
		<span>{wordCount(draft)} {wordCount(draft) === 1 ? 'word' : 'words'}</span>
		<span>{savedAt ? `saved ${savedAt}` : 'saved as you type'}</span>
		{#if photos.rows.length}<span>{photoText(photos.rows.length)}</span>{/if}
		{#if hasEntry}
			<button type="button" class="delete" onclick={remove}>Delete this entry</button>
		{/if}
	</div>
</div>

{#if shown && urls[shown]}
	{@const n = photos.rows.findIndex((p) => p.id === shown) + 1}
	<div class="large-photo" role="dialog" aria-modal="true" aria-label={`Photo ${n}, large`}>
		<button type="button" class="back" aria-label="Close the photo" onclick={() => (shown = null)}
		></button>
		<img src={urls[shown]} alt={`Photo ${n} of ${longDay(day)}`} />
		<button type="button" class="close mono" onclick={() => (shown = null)}>close · esc</button>
	</div>
{/if}

<style>
	.photos {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 14px;
	}
	.photo {
		position: relative;
	}
	.shot {
		display: block;
		width: 112px;
		height: 112px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--neutral-tint);
		overflow: hidden;
		cursor: zoom-in;
	}
	.large .shot {
		width: 148px;
		height: 148px;
	}
	.shot img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}
	.off {
		position: absolute;
		top: 4px;
		right: 4px;
		width: 24px;
		height: 24px;
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: rgb(0 0 0 / 0.55);
		color: #fff;
		font-size: 15px;
		line-height: 1;
	}
	.add {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-width: 112px;
		min-height: 44px;
		padding: 0 12px;
		border: 1px dashed var(--line);
		border-radius: var(--radius-s);
		font-size: 12px;
		color: var(--journal-dark);
		cursor: pointer;
	}
	.add:focus-within {
		outline: 2px solid var(--journal-dark);
		outline-offset: 2px;
	}
	.problem {
		margin-top: 8px;
		font-size: 13px;
		color: var(--journal-dark);
	}
	.large-photo {
		position: fixed;
		inset: 0;
		z-index: 50;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 12px;
		padding: 24px;
		background: rgb(20 18 14 / 0.86);
	}
	.large-photo .back {
		position: absolute;
		inset: 0;
		border: 0;
		background: none;
		cursor: zoom-out;
	}
	.large-photo img {
		position: relative;
		max-width: 100%;
		max-height: calc(100% - 48px);
		border-radius: var(--radius-s);
	}
	.large-photo .close {
		position: relative;
		min-height: 32px;
		padding: 0 12px;
		border: 1px solid rgb(255 255 255 / 0.5);
		border-radius: var(--radius-s);
		background: none;
		color: #fff;
		font-size: 12px;
	}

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
