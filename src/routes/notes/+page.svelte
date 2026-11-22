<script lang="ts">
	// Notes: the list, the open note, and what the note holds and links to.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import Check from '#lib/components/Check.svelte';
	import LinkBox from '#lib/components/LinkBox.svelte';
	import NoteEditor from '#lib/components/NoteEditor.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PersonChip from '#lib/components/PersonChip.svelte';
	import ShareLabel from '#lib/components/ShareLabel.svelte';
	import { parseTags } from '#lib/data/items.js';
	import { wordCount } from '#lib/data/journal.js';
	import {
		NOTES_SQL,
		NOTE_SQL,
		NOTE_TABLES,
		previewText,
		type NoteListRow,
		type NoteRow
	} from '#lib/data/notes.js';
	import { ago } from '#lib/data/overview.js';
	import { splitWords } from '#lib/data/refs.js';
	import { CHILD_TODOS_SQL, TODO_TABLES, type TodoRow } from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { longDay, shortDay, toDay } from '#lib/utils/dates.js';

	const notes = liveQuery<NoteListRow>(NOTES_SQL, () => [], NOTE_TABLES);

	const pickedId = $derived(page.url.searchParams.get('note'));
	const selectedId = $derived(pickedId ?? notes.rows[0]?.id ?? null);
	const noteRows = liveQuery<NoteRow>(NOTE_SQL, () => [selectedId ?? ''], NOTE_TABLES);
	const note = $derived(noteRows.rows[0] ?? null);
	const todos = liveQuery<TodoRow>(CHILD_TODOS_SQL, () => [selectedId ?? ''], TODO_TABLES);

	const unlinked = $derived(notes.rows.filter((n) => n.links === 0).length);
	const linkTo = (id: string) => resolve('/notes') + `?note=${id}`;
	const shortOf = (ms: number) => shortDay(toDay(new Date(ms)));
	const dayOf = (ms: number) => toDay(new Date(ms));

	// ---- saving the text ----
	// The word count of the note as stored. Typing sets it directly until the next save.
	let words = $derived(note ? wordCount(previewText(note.body)) : 0);
	let pending: { id: string; body: string } | null = null;
	let timer: ReturnType<typeof setTimeout> | null = null;
	function flush() {
		if (timer) clearTimeout(timer);
		timer = null;
		const p = pending;
		pending = null;
		if (p) void actions.updateItem(p.id, { body: p.body });
	}
	function onBody(id: string, body: string) {
		words = wordCount(previewText(body));
		// A change to another note is saved first, so it is never lost.
		if (pending && pending.id !== id) flush();
		pending = { id, body };
		if (timer) clearTimeout(timer);
		timer = setTimeout(flush, 600);
	}
	$effect(() => () => flush());

	const blurOnEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
	};
	function saveTitle(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (note && value && value !== note.title) void actions.updateItem(note.id, { title: value });
	}
	function saveTags(e: Event) {
		if (!note) return;
		const tags = parseTags((e.currentTarget as HTMLInputElement).value);
		if (tags.join(' ') !== splitWords(note.tags).sort().join(' '))
			void actions.updateItem(note.id, { tags });
	}

	let newTodo = $state('');
	async function addTodo(e: SubmitEvent) {
		e.preventDefault();
		const title = newTodo.trim();
		if (!note || !title) return;
		await actions.add({ kind: 'todo', title, parentId: note.id });
		newTodo = '';
	}

	async function remove() {
		if (!note || !confirm(`Delete the note "${note.title}"?`)) return;
		flush();
		await actions.deleteItem(note.id);
		await goto(resolve('/notes'), { reset: false });
	}
</script>

<svelte:head><title>Notes · Dua Cerbo</title></svelte:head>

<PageHeader kicker={`${notes.rows.length} notes · ${unlinked} with no link`} title="Notes">
	<a class="btn" data-area="notes" href={resolve('/notes/new')}>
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
		New note
	</a>
</PageHeader>

<Bar home="note" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col list">
		<Panel area="notes" title="notes / recent">
			{#snippet meta()}<span>{notes.rows.length}</span>{/snippet}
			{#each notes.rows as n (n.id)}
				<a class="item" href={linkTo(n.id)} aria-current={n.id === selectedId ? 'true' : undefined}>
					<span class="top">
						<strong>{n.title || 'Untitled'}</strong><span class="mono when">
							{ago(n.updated_at, clock.now, shortOf)}
						</span>
					</span>
					{#if n.preview}<span class="preview">{previewText(n.preview)}</span>{/if}
					{#if n.tags}<span class="mono tags">
							{splitWords(n.tags)
								.map((t) => '#' + t)
								.join(' ')}
						</span>{/if}
				</a>
			{:else}
				{#if notes.ready}<p class="empty">
						No notes yet. Type <span class="mono">/note</span> and a title in the bar.
					</p>{/if}
			{/each}
		</Panel>
	</div>

	{#if note}
		<div class="col main">
			<Panel area="notes" title="note / open">
				{#snippet meta()}
					<span>{`${words} ${words === 1 ? 'word' : 'words'} · saved as you type`}</span>
				{/snippet}
				{#key note.id}
					<div class="doc">
						<label class="sr-only" for="note-title">Title</label>
						<input
							id="note-title"
							class="title serif"
							type="text"
							value={note.title}
							placeholder="Title"
							onblur={saveTitle}
							onkeydown={blurOnEnter}
						/>
						<NoteEditor
							value={note.body}
							label="Note text"
							onchange={(md: string) => onBody(note.id, md)}
						/>
					</div>
				{/key}
			</Panel>
		</div>

		<div class="col side">
			<Panel area="tasks" title="note / to-dos">
				{#snippet meta()}<span>
						{todos.rows.filter((t) => t.done_at !== null).length} of {todos.rows.length}
					</span>{/snippet}
				<div class="todos">
					{#each todos.rows as t (t.id)}
						<div class="todo" class:done={t.done_at !== null}>
							<Check
								checked={t.done_at !== null}
								label={`Done: ${t.title}`}
								onchange={(c: boolean) => void actions.setDone(t.id, c)}
							/>
							<a href={resolve('/tasks') + `?item=${t.id}`}>{t.title}</a>
						</div>
					{/each}
					<form onsubmit={addTodo}>
						<label class="sr-only" for="note-todo">Add a to-do to this note</label>
						<input
							id="note-todo"
							type="text"
							placeholder="Add a to-do to this note"
							autocomplete="off"
							bind:value={newTodo}
						/>
					</form>
					<p class="hint">A to-do in a note is a real to-do. It also shows in Tasks.</p>
				</div>
			</Panel>

			<Panel area="notes" title="note / links">
				{#key note.id}<LinkBox itemId={note.id} />{/key}
			</Panel>

			<Panel area="notes" title="note / details">
				{#key note.id}
					<div class="details">
						<div class="field">
							<label class="name mono" for="note-tags">TAGS</label>
							<input
								id="note-tags"
								class="mono tagfield"
								type="text"
								value={splitWords(note.tags)
									.map((t) => '#' + t)
									.join(' ')}
								placeholder="#tag"
								autocomplete="off"
								onblur={saveTags}
								onkeydown={blurOnEnter}
							/>
						</div>
						{#if note.people}
							<div class="field">
								<span class="name mono">MENTIONS</span>
								<span class="chips">
									{#each splitWords(note.people) as p (p)}<PersonChip handle={p} small />{/each}
								</span>
							</div>
						{/if}
						{#if (note.tags ?? '').split(' ').includes('recipe')}
							<div class="field">
								<span class="name mono">RECIPE</span>
								<a href={resolve('/tasks/grocery/recipe') + `?recipe=${note.id}`}>
									Add its ingredients to the grocery list
								</a>
							</div>
						{/if}
						<div class="field">
							<span class="name mono">SHARED</span><ShareLabel itemId={note.id} />
						</div>
						<div class="field">
							<span class="name mono">MADE</span><span>{longDay(dayOf(note.created_at))}</span>
						</div>
						<div class="field">
							<span class="name mono">PLACE</span><span class="quiet">
								No folders. Tags and links say where a note belongs.
							</span>
						</div>
						<div>
							<button type="button" class="btn quiet small" onclick={remove}>
								Delete this note
							</button>
						</div>
					</div>
				{/key}
			</Panel>
		</div>
	{/if}
</div>

<style>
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
	.list {
		flex: 1 1 260px;
	}
	.main {
		flex: 2 1 440px;
	}
	.side {
		flex: 1 1 270px;
	}
	.item {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 11px 14px;
		border-top: 1px solid var(--line-3);
		color: var(--ink);
		text-decoration: none;
	}
	.item:first-of-type {
		border-top: 0;
	}
	.item[aria-current='true'] {
		background: var(--notes-wash);
		box-shadow: inset 3px 0 0 var(--notes);
	}
	.top {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}
	.top strong {
		font-weight: 600;
	}
	.when {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.preview {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
		font-size: 13px;
		color: var(--ink-2);
	}
	.tags {
		font-size: 12px;
		color: var(--tags-mid);
	}
	.empty {
		padding: 14px;
		color: var(--ink-2);
	}
	.doc {
		padding: 20px 22px 22px;
	}
	.title {
		display: block;
		width: 100%;
		margin-bottom: 14px;
		padding: 0;
		border: 0;
		background: transparent;
		font-size: 28px;
		line-height: 1.2;
		font-weight: 600;
		letter-spacing: -0.01em;
		outline: none;
	}
	.todos {
		display: flex;
		flex-direction: column;
		gap: 2px;
		padding: 8px 14px 14px;
	}
	.todo {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 40px;
	}
	.todo a {
		flex: 1;
		min-width: 0;
		color: var(--ink);
		text-decoration: none;
	}
	.todo.done a {
		color: var(--muted);
		text-decoration: line-through;
	}
	.todos input,
	.tagfield {
		width: 100%;
		min-height: 36px;
		padding: 0 10px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.todos form {
		margin-top: 6px;
	}
	.hint {
		margin-top: 8px;
		font-size: 13px;
		color: var(--ink-2);
	}
	.details {
		display: flex;
		flex-direction: column;
		gap: 10px;
		padding: 14px;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 32px;
	}
	.name {
		flex: 0 0 72px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.tagfield {
		flex: 1;
		min-width: 0;
		font-size: 13px;
		color: var(--tags-mid);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.quiet {
		color: var(--muted);
	}
</style>
