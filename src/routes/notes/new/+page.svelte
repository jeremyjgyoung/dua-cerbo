<script lang="ts">
	// New note: one quiet card. A title and a plain place to write.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import NoteEditor from '#lib/components/NoteEditor.svelte';
	import { parseTags } from '#lib/data/items.js';
	import { wordCount } from '#lib/data/journal.js';
	import { previewText } from '#lib/data/notes.js';

	let title = $state('');
	let body = $state('');
	let tagText = $state('');
	let saving = $state(false);

	const words = $derived(wordCount(previewText(body)));

	async function create(e: SubmitEvent) {
		e.preventDefault();
		const name = title.trim();
		if (!name || saving) return;
		saving = true;
		const id = await actions.add({ kind: 'note', title: name, body, tags: parseTags(tagText) });
		await goto(resolve('/notes') + `?note=${id}`);
	}
</script>

<svelte:head><title>New note · Dua Cerbo</title></svelte:head>

<div class="page" data-area="notes">
	<div class="top">
		<h1 class="mono">NOTES / NEW NOTE</h1>
		<a href={resolve('/notes')}>Back to Notes</a>
	</div>

	<form class="card" onsubmit={create}>
		<div class="strip mono"><span class="square" aria-hidden="true"></span>note / new</div>
		<div class="body">
			<label class="sr-only" for="n-title">Title</label>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				id="n-title"
				class="title serif"
				type="text"
				placeholder="Title"
				autocomplete="off"
				autofocus
				bind:value={title}
			/>
			<NoteEditor value="" label="Note text" onchange={(md: string) => (body = md)} />

			<div class="meta">
				<label class="sr-only" for="n-tags">Tags</label>
				<input
					id="n-tags"
					class="mono tags"
					type="text"
					placeholder="#tag"
					autocomplete="off"
					autocapitalize="off"
					bind:value={tagText}
				/>
				<span class="mono words">{words} {words === 1 ? 'word' : 'words'}</span>
			</div>

			<div class="buttons">
				<button type="submit" class="btn solid create" disabled={title.trim() === '' || saving}>
					Create note
				</button>
				<a class="cancel" href={resolve('/notes')}>Discard</a>
			</div>
		</div>
	</form>

	<p class="fast">After you create it, you can add to-dos and links to the note.</p>
</div>

<style>
	.page {
		max-width: 720px;
		margin: 0 auto;
	}
	.top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 8px 24px;
		min-height: 40px;
	}
	h1 {
		font-size: 12px;
		font-weight: 400;
		letter-spacing: 0.04em;
		color: var(--muted);
	}
	.top a,
	.cancel {
		display: inline-flex;
		align-items: center;
		min-height: 44px;
		color: var(--ink-2);
	}
	.card {
		margin-top: 40px;
		border: 1px solid var(--line);
		border-radius: var(--radius);
		background: var(--panel);
		overflow: hidden;
	}
	.strip {
		display: flex;
		align-items: center;
		gap: 8px;
		padding: 9px 16px;
		background: var(--notes-tint);
		color: var(--notes-dark);
		font-size: 12px;
	}
	.square {
		width: 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--notes);
	}
	.body {
		padding: 32px 36px 24px;
	}
	.title {
		display: block;
		width: 100%;
		min-height: 48px;
		margin-bottom: 14px;
		padding: 0;
		border: 0;
		background: transparent;
		font-size: 32px;
		font-weight: 600;
		letter-spacing: -0.01em;
		outline: none;
	}
	.title::placeholder {
		color: var(--hollow);
		font-weight: 400;
	}
	.meta {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 20px;
		padding-top: 16px;
		border-top: 1px solid var(--line-3);
	}
	.tags {
		flex: 1 1 200px;
		min-width: 0;
		min-height: 40px;
		padding: 0 12px;
		border: 1px dashed var(--tags-dash);
		border-radius: var(--radius-s);
		background: var(--panel);
		font-size: 13px;
		color: var(--tags-dark);
	}
	.words {
		font-size: 12px;
		color: var(--muted);
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		margin-top: 20px;
	}
	.create {
		min-height: 44px;
		padding: 0 18px;
		background: var(--notes-button);
	}
	.fast {
		margin: 16px 2px 0;
		font-size: 13px;
		color: var(--muted);
	}
	@media (max-width: 560px) {
		.card {
			margin-top: 16px;
		}
		.body {
			padding: 20px 16px;
		}
		.title {
			font-size: 26px;
		}
	}
</style>
