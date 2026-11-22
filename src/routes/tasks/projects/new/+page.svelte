<script lang="ts">
	// New project: a name, one line for the goal, and the sections in order.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { actions } from '#lib/actions.js';
	import QuietCard from '#lib/components/QuietCard.svelte';

	let name = $state('');
	let goal = $state('');
	let due = $state('');
	let tagText = $state('');
	let sections = $state<string[]>([]);
	let draft = $state('');
	let saving = $state(false);

	const tags = $derived(
		tagText
			.split(/[\s,]+/)
			.map((t) => t.replace(/^#/, '').toLowerCase())
			.filter(Boolean)
	);
	function sectionKey(e: KeyboardEvent) {
		if (e.key !== 'Enter') return;
		// Enter in this field adds a section. It does not make the project.
		e.preventDefault();
		const s = draft.trim();
		if (!s) return;
		sections = [...sections, s];
		draft = '';
	}
	const command = $derived(
		[
			'/project',
			name.trim().toLowerCase() || 'name of the project',
			...tags.map((t) => '#' + t)
		].join(' ')
	);

	async function make(e: SubmitEvent) {
		e.preventDefault();
		const title = name.trim();
		if (!title || saving) return;
		saving = true;
		const id = await actions.addProject({
			title,
			goal,
			dueDay: due || null,
			tags,
			sections: draft.trim() ? [...sections, draft.trim()] : sections
		});
		await goto(resolve('/tasks/projects/[id]', { id }));
	}
</script>

<QuietCard
	crumb="PROJECTS / NEW PROJECT"
	backHref={resolve('/tasks/projects')}
	backLabel="Back to Projects"
	strip="project / new"
	label="New project"
	onsubmit={make}
>
	<label class="sr-only" for="p-name">Name of the project</label>
	<!-- svelte-ignore a11y_autofocus -->
	<input
		id="p-name"
		class="q-title"
		type="text"
		placeholder="Name the project"
		autocomplete="off"
		autofocus
		bind:value={name}
	/>
	<label class="sr-only" for="p-goal">What done looks like</label>
	<input
		id="p-goal"
		class="q-line"
		type="text"
		placeholder="What does done look like? One line, if you want."
		autocomplete="off"
		bind:value={goal}
	/>

	<div class="q-pills">
		<label class="q-pill" class:unset={!due}>
			<span class="q-k">DUE</span>
			<input type="date" bind:value={due} />
		</label>
		<label class="q-pill" class:unset={tags.length === 0}>
			<span class="q-k">TAGS</span>
			<input
				class="tags"
				type="text"
				placeholder="#tag"
				autocomplete="off"
				autocapitalize="off"
				bind:value={tagText}
			/>
		</label>
	</div>

	<div class="sections">
		<div class="q-k" id="p-sections">SECTIONS{sections.length ? ' · IN THIS ORDER' : ''}</div>
		<div class="chips" role="group" aria-labelledby="p-sections">
			{#each sections as s, i (i)}
				<span class="chip">
					{s}
					<button
						type="button"
						aria-label={`Take off the section ${s}`}
						onclick={() => (sections = sections.filter((_, j) => j !== i))}
					>
						<svg
							aria-hidden="true"
							width="10"
							height="10"
							viewBox="0 0 10 10"
							fill="none"
							stroke="currentColor"
							stroke-width="1.6"
							stroke-linecap="round"
						>
							<path d="M2 2l6 6M8 2l-6 6" />
						</svg>
					</button>
				</span>
			{/each}
			<label class="sr-only" for="p-section">Add a section</label>
			<input
				id="p-section"
				type="text"
				placeholder="Add a section, then Enter"
				autocomplete="off"
				bind:value={draft}
				onkeydown={sectionKey}
			/>
		</div>
		<p class="hint">
			{#if sections.length}
				Sections are only headings. You can add, drop and move them at any time.
			{:else}
				No sections: the project is one plain list. You can add sections later.
			{/if}
		</p>
	</div>

	<p class="q-where">
		Goes to Projects, under Tasks. Its to-dos reach your day only when you give them one.
	</p>

	<div class="q-buttons">
		<button type="submit" class="btn solid" disabled={name.trim() === '' || saving}>
			Make the project<span class="key">↵</span>
		</button>
		<a class="q-cancel" href={resolve('/tasks/projects')}>Cancel</a>
	</div>

	{#snippet fast()}Faster, from any screen: <span class="mono">{command}</span>{/snippet}
</QuietCard>

<style>
	.sections {
		margin-top: 24px;
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px;
		margin-top: 8px;
	}
	.chip {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		min-height: 40px;
		padding: 0 4px 0 12px;
		border-radius: var(--radius-s);
		background: var(--tasks-tint);
		color: var(--tasks-dark);
		font-weight: 500;
	}
	.chip button {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 32px;
		height: 32px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-xs);
		background: none;
		color: inherit;
	}
	.chips input {
		flex: 1 1 180px;
		min-width: 0;
		min-height: 40px;
		padding: 0 12px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius-s);
		background: transparent;
	}
	.hint {
		margin-top: 8px;
		font-size: 13px;
		color: var(--muted);
	}
</style>
