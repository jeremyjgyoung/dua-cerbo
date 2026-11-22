<script lang="ts">
	// Saved media: a grid of what you saved, and the selected item with your own notes on it.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import LinkBox from '#lib/components/LinkBox.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import ShareLabel from '#lib/components/ShareLabel.svelte';
	import { parseTags } from '#lib/data/items.js';
	import { splitWords } from '#lib/data/refs.js';
	import {
		MEDIA_KINDS,
		SAVED_KINDS_SQL,
		SAVED_ONE_SQL,
		SAVED_SQL,
		SAVED_TABLES,
		STATUS_TEXT,
		hostOf,
		type MediaKind,
		type MediaStatus,
		type SavedItemRow
	} from '#lib/data/saved.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { shortDay, toDay } from '#lib/utils/dates.js';

	const TYPE_LABELS: Record<MediaKind, string> = {
		link: 'Links',
		article: 'Articles',
		video: 'Videos',
		podcast: 'Podcasts',
		book: 'Books',
		image: 'Images',
		file: 'Files'
	};

	const type = $derived.by(() => {
		const t = page.url.searchParams.get('type') ?? '';
		return (MEDIA_KINDS as readonly string[]).includes(t) ? t : '';
	});
	const items = liveQuery<SavedItemRow>(SAVED_SQL, () => [type, type], SAVED_TABLES);
	const kinds = liveQuery<{ media_kind: MediaKind; n: number }>(
		SAVED_KINDS_SQL,
		() => [],
		SAVED_TABLES
	);

	const total = $derived(kinds.rows.reduce((sum, k) => sum + k.n, 0));
	const all = liveQuery<SavedItemRow>(SAVED_SQL, () => ['', ''], SAVED_TABLES);
	const waiting = $derived(all.rows.filter((i) => i.status === 'todo').length);
	const going = $derived(all.rows.filter((i) => i.status === 'going').length);

	const pickedId = $derived(page.url.searchParams.get('item'));
	const selectedId = $derived(pickedId ?? items.rows[0]?.id ?? null);
	const selectedRows = liveQuery<SavedItemRow>(
		SAVED_ONE_SQL,
		() => [selectedId ?? ''],
		SAVED_TABLES
	);
	const selected = $derived(selectedRows.rows[0] ?? null);

	const href = (params: { type?: string; item?: string }) => {
		// Used only to build one address, then thrown away.
		// eslint-disable-next-line svelte/prefer-svelte-reactivity
		const q = new URLSearchParams();
		const t = params.type ?? type;
		if (t) q.set('type', t);
		if (params.item) q.set('item', params.item);
		const s = q.toString();
		return resolve('/saved') + (s ? `?${s}` : '');
	};

	const STATUSES: MediaStatus[] = ['todo', 'going', 'done'];
	const blurOnEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
	};
	const text = (e: Event) => (e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;

	function saveTitle(e: Event) {
		const v = text(e).trim();
		if (selected && v && v !== selected.title) void actions.updateItem(selected.id, { title: v });
	}
	function saveNotes(e: Event) {
		if (selected && text(e) !== selected.body)
			void actions.updateItem(selected.id, { body: text(e) });
	}
	function saveTags(e: Event) {
		if (!selected) return;
		const tags = parseTags(text(e));
		if (tags.join(' ') !== splitWords(selected.tags).sort().join(' '))
			void actions.updateItem(selected.id, { tags });
	}
	function saveUrl(e: Event) {
		if (selected && text(e).trim() !== (selected.url ?? ''))
			void actions.updateMedia(selected.id, { url: text(e) });
	}
	function saveLength(e: Event) {
		if (selected && text(e).trim() !== (selected.length_text ?? ''))
			void actions.updateMedia(selected.id, { length_text: text(e) });
	}
	async function remove() {
		if (!selected || !confirm(`Delete "${selected.title}" from Saved?`)) return;
		await actions.deleteItem(selected.id);
		await goto(href({}), { reset: false });
	}
</script>

<svelte:head><title>Saved · Dua Cerbo</title></svelte:head>

<PageHeader kicker={`${total} saved · ${waiting} not started · ${going} started`} title="Saved">
	<div class="filters" role="group" aria-label="Type" data-area="saved">
		<a
			class="btn small"
			class:solid={type === ''}
			class:quiet={type !== ''}
			href={href({ type: '' })}
			aria-current={type === '' ? 'true' : undefined}
		>
			All {total}
		</a>
		{#each kinds.rows as k (k.media_kind)}
			<a
				class="btn small"
				class:solid={type === k.media_kind}
				class:quiet={type !== k.media_kind}
				href={href({ type: k.media_kind })}
				aria-current={type === k.media_kind ? 'true' : undefined}
			>
				{TYPE_LABELS[k.media_kind]}
				{k.n}
			</a>
		{/each}
	</div>
</PageHeader>

<Bar home="saved" />

<div class="cols" data-sveltekit-reset="false">
	<div class="col main">
		<Panel area="saved" title="saved / newest first">
			{#snippet meta()}<span>{items.rows.length}</span>{/snippet}
			<div class="grid">
				{#each items.rows as s (s.id)}
					<a
						class="card"
						href={href({ item: s.id })}
						aria-current={s.id === selectedId ? 'true' : undefined}
					>
						<span class="thumb mono">
							{s.media_kind.toUpperCase()}{#if s.length_text}<span>{s.length_text}</span>{/if}
						</span>
						<strong>{s.title}</strong>
						{#if s.tags}<span class="mono tags">
								{splitWords(s.tags)
									.map((t) => '#' + t)
									.join(' ')}
							</span>{/if}
						<span class="bottom mono">
							<span class="status {s.status}">{STATUS_TEXT[s.status]}</span>
							<span class="when">{shortDay(toDay(new Date(s.created_at)))}</span>
						</span>
					</a>
				{:else}
					{#if items.ready}<p class="empty">
							Nothing saved here yet. Type <span class="mono">/save</span> and paste a link in the bar.
						</p>{/if}
				{/each}
			</div>
			<div class="foot">
				Save from any screen with <span class="mono">/save</span> in the bar. A saved item is a note with
				a source attached.
			</div>
		</Panel>
	</div>

	{#if selected}
		<div class="col side">
			<Panel area="saved" title="saved / selected">
				{#snippet meta()}<span>{STATUS_TEXT[selected.status]}</span>{/snippet}
				{#key selected.id}
					<div class="detail">
						<label class="sr-only" for="s-title">Title</label>
						<input
							id="s-title"
							class="title serif"
							type="text"
							value={selected.title}
							onblur={saveTitle}
							onkeydown={blurOnEnter}
						/>

						<div class="status-row" role="group" aria-label="Status">
							{#each STATUSES as st (st)}
								<button
									type="button"
									class="btn small"
									class:solid={selected.status === st}
									class:quiet={selected.status !== st}
									aria-pressed={selected.status === st}
									onclick={() => actions.updateMedia(selected.id, { status: st })}
								>
									{STATUS_TEXT[st].replace(/^./, (c) => c.toUpperCase())}
								</button>
							{/each}
						</div>

						<div class="fields">
							<div class="field">
								<label class="name mono" for="s-url">LINK</label>
								<input
									id="s-url"
									type="url"
									value={selected.url ?? ''}
									placeholder="https://"
									autocomplete="off"
									onblur={saveUrl}
									onkeydown={blurOnEnter}
								/>
							</div>
							{#if selected.url}
								<div class="field">
									<span class="name mono">SOURCE</span>
									<a href={selected.url} target="_blank" rel="noopener noreferrer external">
										Open {hostOf(selected.url) || 'the link'}
									</a>
								</div>
							{/if}
							<div class="field">
								<label class="name mono" for="s-type">TYPE</label>
								<select
									id="s-type"
									value={selected.media_kind}
									onchange={(e) =>
										actions.updateMedia(selected.id, {
											media_kind: e.currentTarget.value as MediaKind
										})}
								>
									{#each MEDIA_KINDS as k (k)}<option value={k}>
											{TYPE_LABELS[k].replace(/s$/, '')}
										</option>{/each}
								</select>
							</div>
							<div class="field">
								<label class="name mono" for="s-length">LENGTH</label>
								<input
									id="s-length"
									type="text"
									value={selected.length_text ?? ''}
									placeholder="12 min, 300 pages…"
									autocomplete="off"
									onblur={saveLength}
									onkeydown={blurOnEnter}
								/>
							</div>
							<div class="field">
								<label class="name mono" for="s-tags">TAGS</label>
								<input
									id="s-tags"
									class="mono tagfield"
									type="text"
									value={splitWords(selected.tags)
										.map((t) => '#' + t)
										.join(' ')}
									placeholder="#tag"
									autocomplete="off"
									onblur={saveTags}
									onkeydown={blurOnEnter}
								/>
							</div>
							{#if (selected.tags ?? '').split(' ').includes('recipe')}
								<div class="field">
									<span class="name mono">RECIPE</span>
									<a href={resolve('/tasks/grocery/recipe') + `?recipe=${selected.id}`}>
										Add its ingredients to the grocery list
									</a>
								</div>
							{/if}
							<div class="field">
								<span class="name mono">SHARED</span><ShareLabel itemId={selected.id} />
							</div>
						</div>

						<label class="sub mono" for="s-notes">YOUR NOTES</label>
						<textarea
							id="s-notes"
							rows="5"
							placeholder="What you want to remember from it"
							value={selected.body}
							onblur={saveNotes}></textarea>

						<div class="buttons">
							<button type="button" class="btn quiet small" onclick={remove}>Delete</button>
						</div>
					</div>
				{/key}
			</Panel>

			<Panel area="saved" title="saved / links">
				{#key selected.id}<LinkBox itemId={selected.id} />{/key}
			</Panel>
		</div>
	{/if}
</div>

<style>
	.filters {
		display: flex;
		flex-wrap: wrap;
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
		flex: 2 1 520px;
	}
	.side {
		flex: 1 1 340px;
	}
	.grid {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(190px, 1fr));
		gap: 12px;
		padding: 14px;
	}
	.card {
		display: flex;
		flex-direction: column;
		gap: 8px;
		min-width: 0;
		padding: 10px;
		border: 2px solid var(--line-2);
		border-radius: var(--radius);
		background: var(--panel);
		color: var(--ink);
		text-decoration: none;
	}
	.card[aria-current='true'] {
		border-color: var(--saved);
		background: var(--saved-wash);
	}
	.thumb {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 88px;
		border-radius: var(--radius-xs);
		background: var(--saved-tint);
		color: var(--saved-dark);
		font-size: 11px;
		letter-spacing: 0.08em;
	}
	.card[aria-current='true'] .thumb {
		background: var(--saved);
		color: #fff;
	}
	.thumb span {
		position: absolute;
		right: 6px;
		bottom: 6px;
		padding: 1px 6px;
		border-radius: 4px;
		background: var(--panel);
		color: var(--saved-dark);
		letter-spacing: 0;
	}
	.card strong {
		font-weight: 600;
		line-height: 1.3;
	}
	.tags {
		font-size: 12px;
		color: var(--tags-mid);
	}
	.bottom {
		margin-top: auto;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 8px;
		font-size: 12px;
	}
	.status {
		padding: 2px 8px;
		border: 1px dashed var(--muted);
		border-radius: var(--radius-xs);
		color: var(--ink-2);
	}
	.status.going {
		border: 1px solid transparent;
		background: var(--saved-tint);
		color: var(--saved-dark);
	}
	.status.done {
		border: 1px solid transparent;
		background: var(--saved);
		color: #fff;
	}
	.when {
		color: var(--muted);
	}
	.empty {
		grid-column: 1 / -1;
		color: var(--ink-2);
	}
	.foot {
		padding: 12px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
	}
	.foot .mono {
		font-size: 12px;
	}
	.detail {
		padding: 16px;
	}
	.title {
		display: block;
		width: 100%;
		padding: 0 0 4px;
		border: 0;
		border-bottom: 1px solid var(--line-3);
		border-radius: 0;
		background: transparent;
		font-size: 22px;
		line-height: 1.25;
		font-weight: 600;
	}
	.status-row {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
		margin-top: 12px;
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin-top: 14px;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 32px;
	}
	.name {
		flex: 0 0 64px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.field input,
	.field select {
		flex: 1;
		min-width: 0;
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.field a {
		color: var(--saved-dark);
		font-weight: 600;
	}
	.tagfield {
		font-size: 13px;
		color: var(--tags-mid);
	}
	.sub {
		display: block;
		margin-top: 16px;
		padding-top: 12px;
		border-top: 1px solid var(--line-3);
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	textarea {
		display: block;
		width: 100%;
		margin-top: 8px;
		padding: 9px 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		line-height: 1.5;
		resize: vertical;
	}
	.buttons {
		margin-top: 12px;
	}
</style>
