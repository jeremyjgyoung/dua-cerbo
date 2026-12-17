<script lang="ts">
	// Inbox: captures that have no kind yet. Each one gets a suggestion, and you decide.
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import { INBOX_SQL, suggestKind, type CaptureRow, type SortKind } from '#lib/data/inbox.js';
	import { ago } from '#lib/data/overview.js';
	import { lengthText, recordingOf } from '#lib/data/voice.js';
	import { db } from '#lib/db/index.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { kindOf } from '#lib/design/kinds.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { shortDay, toDay } from '#lib/utils/dates.js';
	import { onDestroy } from 'svelte';

	const captures = liveQuery<CaptureRow>(INBOX_SQL, () => [], ['items', 'recordings']);

	const CHOICES: { kind: SortKind; label: string }[] = [
		{ kind: 'todo', label: 'To-do' },
		{ kind: 'note', label: 'Note' },
		{ kind: 'journal', label: 'Journal' },
		{ kind: 'event', label: 'Event' },
		{ kind: 'saved', label: 'Media' },
		{ kind: 'grocery', label: 'Grocery' },
		{ kind: 'buy', label: 'To buy' }
	];
	const WHERE: Record<SortKind, string> = {
		todo: 'a to-do for today',
		note: 'a note',
		journal: "a line in today's journal entry",
		event: 'an event today',
		saved: 'a saved link',
		grocery: 'on the grocery list',
		buy: 'a clip in To buy'
	};

	let last = $state<string | null>(null);

	// A search hit opens the inbox with its capture marked.
	const marked = $derived(page.url.searchParams.get('item'));
	$effect(() => {
		if (marked && captures.ready)
			document.getElementById(`capture-${marked}`)?.scrollIntoView({ block: 'center' });
	});
	// The text of a capture can be put right before it is sorted.
	function saveText(c: CaptureRow, e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value && value !== c.title) void actions.updateItem(c.id, { title: value });
		else (e.currentTarget as HTMLInputElement).value = c.title;
	}

	async function sort(c: CaptureRow, kind: SortKind) {
		if (playing === c.id) stop();
		await actions.sortCapture(c.id, kind, clock.today);
		last = `"${c.title}" is now ${WHERE[kind]}.`;
	}
	async function discard(c: CaptureRow) {
		if (playing === c.id) stop();
		await actions.deleteItem(c.id);
		last = c.title ? `"${c.title}" was discarded.` : 'The recording was discarded.';
	}

	// ---- hearing a capture that was spoken ----
	/** The capture whose recording is playing now. */
	let playing = $state<string | null>(null);
	let player: HTMLAudioElement | null = null;
	let playerUrl: string | null = null;

	function stop() {
		player?.pause();
		player = null;
		if (playerUrl) URL.revokeObjectURL(playerUrl);
		playerUrl = null;
		playing = null;
	}
	async function hear(c: CaptureRow) {
		const again = playing === c.id;
		stop();
		if (again) return;
		const rec = await recordingOf(db(), c.id);
		if (!rec) return;
		playerUrl = URL.createObjectURL(new Blob([rec.audio as BlobPart], { type: rec.mime }));
		player = new Audio(playerUrl);
		player.onended = stop;
		player.onerror = stop;
		playing = c.id;
		await player.play().catch(stop);
	}
	onDestroy(stop);
	const shortOf = (ms: number) => shortDay(toDay(new Date(ms)));
</script>

<svelte:head><title>Inbox · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={captures.rows.length ? `${captures.rows.length} to sort` : 'nothing to sort'}
	title="Inbox"
/>

<Bar />

<div class="cols">
	<div class="col main">
		<Panel area="inbox" title="inbox / to sort">
			{#snippet meta()}<span>{captures.rows.length}</span>{/snippet}
			{#each captures.rows as c (c.id)}
				{@const guess = suggestKind(c.title)}
				<div class="capture" class:marked={c.id === marked} id={`capture-${c.id}`}>
					<div class="text">
						{#if c.heard_ms !== null}
							<button
								type="button"
								class="hear"
								aria-pressed={playing === c.id}
								aria-label={playing === c.id
									? 'Stop the recording'
									: `Hear the recording${c.title ? ` of "${c.title}"` : ''}`}
								onclick={() => hear(c)}
							>
								{#if playing === c.id}
									<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
										<path d="M2.5 2.5h7v7h-7z" fill="currentColor" />
									</svg>
								{:else}
									<svg aria-hidden="true" width="12" height="12" viewBox="0 0 12 12">
										<path d="M3.5 1.5v9l7-4.5z" fill="currentColor" />
									</svg>
								{/if}
							</button>
						{/if}
						<label class="sr-only" for={`ct-${c.id}`}>The text of this capture</label>
						<input
							id={`ct-${c.id}`}
							class="title"
							type="text"
							value={c.title}
							placeholder="No words yet: play it and type them"
							onblur={(e) => saveText(c, e)}
							onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
						/>
						<span class="when mono">
							{c.heard_ms !== null ? `heard · ${lengthText(c.heard_ms)} · ` : ''}{ago(
								c.created_at,
								clock.now,
								shortOf
							)}
						</span>
					</div>
					<div
						class="choices"
						role="group"
						aria-label={c.title ? `What is "${c.title}"?` : 'What is this recording?'}
					>
						{#each CHOICES as ch (ch.kind)}
							<button
								type="button"
								class="choice"
								class:suggested={ch.kind === guess}
								data-area={kindOf(ch.kind).area}
								disabled={c.title === ''}
								onclick={() => sort(c, ch.kind)}
							>
								<span class="square" aria-hidden="true"
								></span>{ch.label}{#if ch.kind === guess}<span class="hint mono">
										suggested
									</span>{/if}
							</button>
						{/each}
						<button type="button" class="choice discard" onclick={() => discard(c)}>Discard</button>
					</div>
				</div>
			{:else}
				{#if captures.ready}
					<p class="empty">
						The inbox is empty. Type plain text in the bar and press Shift+Enter, or hold the talk
						button and say it, to capture something without deciding what it is.
					</p>
				{/if}
			{/each}
			{#if last}<div class="foot" role="status">{last}</div>{/if}
		</Panel>
	</div>

	<div class="col side">
		<Panel area="inbox" title="inbox / how it works">
			<div class="help">
				<p>A capture is text with no kind yet. Capture first, decide later.</p>
				<p>
					Each capture has one suggestion. The suggestion is a guess from the words: a link is a
					saved item, a time is an event, a first word such as "call" or "buy" is a to-do.
				</p>
				<p>A to-do or an event goes to today. You can move it afterwards.</p>
				<p>
					A capture that was spoken has a play button. Its recording stays on this device, and only
					until the capture is sorted or discarded: after that the words are kept and the sound is
					not.
				</p>
				<p>
					The words come from your browser's own speech recognition. Some browsers, Chrome among
					them, send the sound to their servers to do this.
				</p>
			</div>
		</Panel>
	</div>
</div>

<style>
	.main {
		flex: 1.8 1 520px;
	}
	.side {
		flex: 1 1 280px;
	}
	.capture {
		padding: 14px;
		border-top: 1px solid var(--line-3);
	}
	.capture:first-of-type {
		border-top: 0;
	}
	.text {
		display: flex;
		justify-content: space-between;
		gap: 12px;
	}
	.hear {
		flex: 0 0 36px;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 36px;
		padding: 0;
		border: 1px solid var(--ink);
		border-radius: 18px;
		background: var(--panel);
		color: var(--ink);
	}
	.hear[aria-pressed='true'] {
		background: var(--ink);
		color: #ffffff;
	}
	.choice:disabled {
		color: var(--muted);
	}
	.title {
		flex: 1;
		min-width: 0;
		min-height: 36px;
		padding: 0 6px;
		margin-left: -6px;
		border: 1px solid transparent;
		border-radius: var(--radius-s);
		background: transparent;
		font-size: 16px;
		font-weight: 500;
	}
	.title:hover,
	.title:focus {
		border-color: var(--line);
		background: var(--panel);
	}
	.capture.marked {
		background: var(--inbox-tint, var(--ground));
	}
	.when {
		font-size: 12px;
		color: var(--muted);
		white-space: nowrap;
	}
	.choices {
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
		margin-top: 10px;
	}
	.choice {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		min-height: 36px;
		padding: 0 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		color: var(--ink);
	}
	.choice .square {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--a);
	}
	.choice.suggested {
		border: 2px solid var(--a-line);
		font-weight: 600;
	}
	.hint {
		font-size: 11px;
		font-weight: 400;
		color: var(--a-dark);
	}
	.choice.discard {
		border-style: dashed;
		border-color: var(--dash);
		color: var(--ink-2);
	}
	.empty,
	.help {
		padding: 14px;
		color: var(--ink-2);
	}
	.help {
		display: flex;
		flex-direction: column;
		gap: 10px;
	}
	.foot {
		padding: 10px 14px;
		border-top: 1px solid var(--line-3);
		background: var(--ground);
		color: var(--ink-2);
	}
</style>
