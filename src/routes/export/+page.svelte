<script lang="ts">
	// Export: take your data out. Every item as a Markdown file, or the whole database as one file.
	// Until sync exists, this is also the only backup.
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import { buildExport, zipFiles } from '#lib/data/export.js';
	import { db } from '#lib/db/index.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { areaById, kindOf, type ItemKind } from '#lib/design/kinds.js';
	import { clock } from '#lib/utils/clock.svelte.js';

	// An export is of every space, so the counts are too.
	const counts = liveQuery<{ kind: ItemKind; n: number }>(
		`SELECT i.kind, COUNT(*) AS n FROM all_items i
		JOIN spaces s ON s.id = i.space_id AND s.deleted_at IS NULL
		WHERE i.deleted_at IS NULL GROUP BY i.kind`,
		() => [],
		['items', 'spaces']
	);
	const spaces = liveQuery<{ n: number }>(
		'SELECT COUNT(*) AS n FROM spaces WHERE deleted_at IS NULL',
		() => [],
		['spaces']
	);
	const many = $derived((spaces.rows[0]?.n ?? 1) > 1);
	const ORDER: ItemKind[] = [
		'todo',
		'project',
		'checklist',
		'grocery',
		'buy',
		'event',
		'journal',
		'note',
		'saved',
		'capture'
	];
	const rows = $derived(
		ORDER.map((kind) => ({
			kind,
			area: areaById(kindOf(kind).area),
			n: counts.rows.find((c) => c.kind === kind)?.n ?? 0
		})).filter((r) => r.n > 0)
	);
	const total = $derived(rows.reduce((sum, r) => sum + r.n, 0));

	let busy = $state<'' | 'markdown' | 'database'>('');
	let message = $state('');

	function download(bytes: Uint8Array, name: string, type: string) {
		const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }));
		const a = document.createElement('a');
		a.href = url;
		a.download = name;
		document.body.append(a);
		a.click();
		a.remove();
		setTimeout(() => URL.revokeObjectURL(url), 10_000);
	}

	async function markdown() {
		busy = 'markdown';
		message = '';
		try {
			const files = await buildExport(db());
			download(await zipFiles(files), `dua-cerbo-${clock.today}.zip`, 'application/zip');
			const photos = files.filter((f) => f.bytes).length;
			message = `${files.length - photos} Markdown files${photos ? ` and ${photos === 1 ? '1 photo' : `${photos} photos`}` : ''} were put in dua-cerbo-${clock.today}.zip.`;
		} catch (err) {
			message = `The export did not work: ${err instanceof Error ? err.message : String(err)}`;
		}
		busy = '';
	}

	async function database() {
		busy = 'database';
		message = '';
		try {
			download(
				await db().exportFile(),
				`dua-cerbo-${clock.today}.sqlite`,
				'application/vnd.sqlite3'
			);
			message = `The database was saved as dua-cerbo-${clock.today}.sqlite.`;
		} catch (err) {
			message = `The export did not work: ${err instanceof Error ? err.message : String(err)}`;
		}
		busy = '';
	}
</script>

<svelte:head><title>Export · Dua Cerbo</title></svelte:head>

<PageHeader
	kicker={`${total} items${many ? ` in ${spaces.rows[0].n} spaces` : ''} · stored in this browser only`}
	title="Export"
/>

<div class="cols">
	<Panel area="today" title="export / markdown">
		{#snippet meta()}<span>{total} files</span>{/snippet}
		<div class="box">
			<p>
				One Markdown file for each item, in a folder for each area, packed in one zip file. Each
				file starts with a short header: its ID, kind, tags, people and dates.
				{#if many}Every space is in the zip file, each in a folder of its own.{/if}
			</p>
			<div class="areas mono">
				{#each rows as r (r.kind)}
					<span data-area={r.area.id}>
						<span class="square" aria-hidden="true"></span>{r.area.label.toLowerCase()}/ · {r.n}
					</span>
				{/each}
			</div>
			<button
				type="button"
				class="btn solid"
				data-area="today"
				disabled={busy !== '' || total === 0}
				onclick={markdown}
			>
				{busy === 'markdown' ? 'Packing…' : 'Download the Markdown files'}
			</button>
		</div>
	</Panel>

	<Panel area="today" title="export / database">
		{#snippet meta()}<span>.sqlite</span>{/snippet}
		<div class="box">
			<p>
				The whole database as one SQLite file: every {many ? 'space, ' : ''}item, tag, person and
				link, and the full history of changes. Any SQLite tool can open it.
			</p>
			<button type="button" class="btn" data-area="today" disabled={busy !== ''} onclick={database}>
				{busy === 'database' ? 'Saving…' : 'Download the database file'}
			</button>
		</div>
	</Panel>
</div>

{#if message}<p class="message" role="status">{message}</p>{/if}

<p class="note">
	Your data is stored in this browser on this device, and nowhere else. A browser can clear stored
	data, so make an export from time to time until sync exists.
</p>

<style>
	.cols > :global(.panel) {
		flex: 1 1 340px;
	}
	.box {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 14px;
		padding: 16px;
		color: var(--ink-2);
	}
	.areas {
		display: flex;
		flex-wrap: wrap;
		gap: 6px 16px;
		font-size: 12px;
	}
	.areas span {
		display: inline-flex;
		align-items: center;
		gap: 6px;
	}
	.square {
		width: 8px;
		height: 8px;
		border-radius: 2px;
		background: var(--a);
	}
	.message {
		margin-top: var(--gap);
		padding: 10px 14px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.note {
		max-width: 68ch;
		margin-top: var(--gap);
		color: var(--ink-2);
	}
</style>
