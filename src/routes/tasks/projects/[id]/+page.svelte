<script lang="ts">
	// One project: its to-dos in its sections, with their steps, and what the project is about.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import Bar from '#lib/bar/Bar.svelte';
	import LinkBox from '#lib/components/LinkBox.svelte';
	import PageHeader from '#lib/components/PageHeader.svelte';
	import Panel from '#lib/components/Panel.svelte';
	import PersonChip from '#lib/components/PersonChip.svelte';
	import ShareLabel from '#lib/components/ShareLabel.svelte';
	import TaskTree from '#lib/components/TaskTree.svelte';
	import TaskViews from '#lib/components/TaskViews.svelte';
	import TodoDetail from '#lib/components/TodoDetail.svelte';
	import {
		PROJECT_SECTIONS_SQL,
		PROJECT_SQL,
		PROJECT_TABLES,
		projectState,
		type ProjectRow,
		type SectionRow
	} from '#lib/data/projects.js';
	import { splitWords } from '#lib/data/refs.js';
	import { ONE_SQL, PROJECT_TODOS_SQL, TODO_TABLES, type TodoRow } from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { dateText, durationText } from '#lib/utils/dates.js';

	const id = $derived(page.params.id ?? '');
	const found = liveQuery<ProjectRow>(PROJECT_SQL, () => [id], PROJECT_TABLES);
	const project = $derived(found.rows[0]);
	const sections = liveQuery<SectionRow>(PROJECT_SECTIONS_SQL, () => [id], PROJECT_TABLES);
	const todos = liveQuery<TodoRow>(PROJECT_TODOS_SQL, () => [id], TODO_TABLES);

	const here = $derived(resolve('/tasks/projects/[id]', { id }));
	const linkTo = (todoId: string) => here + `?item=${todoId}`;
	const selectedId = $derived(page.url.searchParams.get('item'));
	const selected = liveQuery<TodoRow>(ONE_SQL, () => [selectedId ?? ''], TODO_TABLES);

	const standing = $derived(project ? projectState(project) : 'active');
	/** The first words of the name, for the panel headers: "lisbon trip". */
	const short = $derived((project?.title ?? '').split(/[,:(]/)[0].trim().toLowerCase());
	const loose = $derived(todos.rows.filter((t) => !t.section_id));
	const inSection = (sectionId: string) => todos.rows.filter((t) => t.section_id === sectionId);

	// A section whose to-dos are all done starts closed. A click on "show" or "hide" wins.
	let chosen = $state<Record<string, boolean>>({});
	const isOpen = (s: SectionRow) => chosen[s.id] ?? !(s.todos > 0 && s.todos_done === s.todos);

	let drafts = $state<Record<string, string>>({});
	async function addTodo(e: SubmitEvent, sectionId: string | null) {
		e.preventDefault();
		const key = sectionId ?? '';
		const title = (drafts[key] ?? '').trim();
		if (!title) return;
		drafts[key] = '';
		await actions.add({ kind: 'todo', title, projectId: id, sectionId, day: null });
	}

	let newSection = $state('');
	async function addSection(e: SubmitEvent) {
		e.preventDefault();
		if (await actions.addSection(id, newSection)) newSection = '';
	}
	function saveSectionName(s: SectionRow, e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value && value !== s.name) void actions.renameSection(id, s.id, value);
	}
	function removeSection(s: SectionRow) {
		if (s.todos && !confirm(`Take away the section "${s.name}"? Its to-dos stay in the project.`))
			return;
		void actions.removeSection(id, s.id);
	}

	function saveTitle(e: Event) {
		const value = (e.currentTarget as HTMLInputElement).value.trim();
		if (value && value !== project.title) void actions.updateProject(id, { title: value });
	}
	function saveGoal(e: Event) {
		const value = (e.currentTarget as HTMLTextAreaElement).value.trim();
		if (value !== project.body) void actions.updateProject(id, { body: value });
	}
	function saveTags(e: Event) {
		const tags = (e.currentTarget as HTMLInputElement).value
			.split(/[\s,]+/)
			.map((t) => t.replace(/^#/, '').toLowerCase())
			.filter(Boolean);
		if (tags.join(' ') !== splitWords(project.tags).join(' '))
			void actions.updateProject(id, { tags });
	}
	const blurOnEnter = (e: KeyboardEvent) => {
		if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
	};
	async function remove() {
		if (
			!confirm(
				`Delete "${project.title}" and everything in it? Its to-dos go, with their steps, and so do checklists in use inside it.`
			)
		)
			return;
		await actions.deleteProject(id);
		await goto(resolve('/tasks/projects'));
	}
	const tagText = $derived(
		splitWords(project?.tags ?? null)
			.map((t) => '#' + t)
			.join(' ')
	);
</script>

{#if project}
	<PageHeader
		kicker={`projects · ${project.todos_done} of ${project.todos} done${project.due_day ? ` · due ${dateText(project.due_day)}` : ''}${standing === 'active' ? '' : ` · ${standing}`}`}
		title={project.title}
	>
		<a
			class="btn"
			data-area="tasks"
			href={resolve('/tasks/new') + `?project=${encodeURIComponent(id)}`}
		>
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
			New to-do
		</a>
		<TaskViews current="projects" />
	</PageHeader>
	{#if project.body}<p class="goal">{project.body}</p>{/if}

	<Bar home="todo" into={{ id, title: project.title }} />

	<div class="cols" data-sveltekit-reset="false">
		<div class="col main">
			<!-- Always there, so a to-do with no section can be added to a project that has sections. -->
			{#if todos.ready}
				<Panel
					area="tasks"
					title={sections.rows.length ? `${short} / no section` : `${short} / to-dos`}
				>
					{#snippet meta()}<span>
							{loose.filter((t) => t.done_at !== null).length} of {loose.length}
						</span>{/snippet}
					<TaskTree todos={loose} {linkTo} {selectedId} showDay hideProject />
					<form class="add" onsubmit={(e) => addTodo(e, null)}>
						<label class="sr-only" for="add-loose">Add a to-do to {project.title}</label>
						<input
							id="add-loose"
							type="text"
							placeholder="Add a to-do"
							autocomplete="off"
							bind:value={drafts['']}
						/>
					</form>
				</Panel>
			{/if}

			{#each sections.rows as s (s.id)}
				{@const open = isOpen(s)}
				<Panel area="tasks" title={`${short} / ${s.name.toLowerCase()}`}>
					{#snippet meta()}
						<span>{s.todos_done} of {s.todos}</span>
						<button
							type="button"
							class="toggle"
							aria-expanded={open}
							aria-label={`${open ? 'Hide' : 'Show'} the section ${s.name}`}
							onclick={() => (chosen[s.id] = !open)}
						>
							{open ? 'hide' : 'show'}
						</button>
					{/snippet}
					{#if open}
						<TaskTree todos={inSection(s.id)} {linkTo} {selectedId} showDay hideProject />
						<form class="add" onsubmit={(e) => addTodo(e, s.id)}>
							<label class="sr-only" for={`add-${s.id}`}>Add a to-do to {s.name}</label>
							<input
								id={`add-${s.id}`}
								type="text"
								placeholder={`Add a to-do to ${s.name}`}
								autocomplete="off"
								bind:value={drafts[s.id]}
							/>
						</form>
					{/if}
				</Panel>
			{/each}

			<form class="strip dashed" onsubmit={addSection}>
				<label for="new-section">Add a section</label>
				<input
					id="new-section"
					type="text"
					placeholder="Its name, then Enter"
					autocomplete="off"
					bind:value={newSection}
				/>
			</form>
		</div>

		<div class="col side">
			{#if selected.rows[0]}
				<TodoDetail
					todo={selected.rows[0]}
					{linkTo}
					ondeleted={() => goto(here, { reset: false })}
				/>
			{/if}

			<Panel area="tasks" title="project / about">
				{#snippet meta()}<span>{standing}</span>{/snippet}
				<div class="about">
					{#key id}
						<label class="sr-only" for="p-title">Name of the project</label>
						<input
							id="p-title"
							class="title serif"
							type="text"
							value={project.title}
							onblur={saveTitle}
							onkeydown={blurOnEnter}
						/>
						<label class="sr-only" for="p-goal">What done looks like</label>
						<textarea
							id="p-goal"
							rows="2"
							placeholder="What does done look like?"
							value={project.body}
							onblur={saveGoal}></textarea>
					{/key}

					<div class="tiles">
						<div>
							<div class="num serif">{project.todos_done} of {project.todos}</div>
							<div class="cap mono">to-dos done</div>
						</div>
						<div>
							<div class="num serif">
								{project.left_min ? durationText(project.left_min) : 'none'}
							</div>
							<div class="cap mono">left, by your estimates</div>
						</div>
					</div>

					<div class="fields">
						<div class="field">
							<label class="k mono" for="p-due">DUE</label>
							<input
								id="p-due"
								type="date"
								value={project.due_day ?? ''}
								onchange={(e) =>
									actions.updateProject(id, { due_day: e.currentTarget.value || null })}
							/>
						</div>
						<div class="field">
							<label class="k mono" for="p-tags">TAGS</label>
							{#key tagText}
								<input
									id="p-tags"
									class="mono tags"
									type="text"
									value={tagText}
									placeholder="#tag"
									onblur={saveTags}
									onkeydown={blurOnEnter}
								/>
							{/key}
						</div>
						{#if project.people}
							<div class="field">
								<span class="k mono">WITH</span>
								<span class="chips">
									{#each splitWords(project.people) as h (h)}<PersonChip handle={h} small />{/each}
									<span class="note">mentions only</span>
								</span>
							</div>
						{/if}
						<div class="field">
							<span class="k mono">SHARED</span>
							<ShareLabel itemId={id} />
						</div>
					</div>

					<LinkBox itemId={id} />

					<div class="buttons">
						{#if standing === 'done'}
							<button
								type="button"
								class="btn"
								onclick={() => actions.updateProject(id, { done: false })}
							>
								Open it again
							</button>
						{:else}
							<button
								type="button"
								class="btn solid"
								onclick={() => actions.updateProject(id, { done: true })}
							>
								Mark the project done
							</button>
							<button
								type="button"
								class="btn"
								onclick={() =>
									actions.updateProject(id, {
										status: standing === 'someday' ? 'active' : 'someday'
									})}
							>
								{standing === 'someday' ? 'Make it active' : 'Move to someday'}
							</button>
						{/if}
						<button type="button" class="btn quiet" onclick={remove}>Delete</button>
					</div>
				</div>
			</Panel>

			{#if sections.rows.length}
				<Panel area="tasks" title="project / sections">
					{#snippet meta()}<span>first to last</span>{/snippet}
					<ol class="order">
						{#each sections.rows as s, i (s.id)}
							<li>
								<label class="sr-only" for={`sec-${s.id}`}>Name of section {i + 1}</label>
								<input
									id={`sec-${s.id}`}
									type="text"
									value={s.name}
									onblur={(e) => saveSectionName(s, e)}
									onkeydown={blurOnEnter}
								/>
								<button
									type="button"
									class="icon"
									aria-label={`Move ${s.name} earlier`}
									disabled={i === 0}
									onclick={() => actions.moveSection(id, s.id, -1)}
								>
									<svg
										aria-hidden="true"
										width="12"
										height="12"
										viewBox="0 0 12 12"
										fill="none"
										stroke="currentColor"
										stroke-width="1.8"
										stroke-linecap="round"
										stroke-linejoin="round"
									>
										<path d="M2 8l4-4 4 4" />
									</svg>
								</button>
								<button
									type="button"
									class="icon"
									aria-label={`Move ${s.name} later`}
									disabled={i === sections.rows.length - 1}
									onclick={() => actions.moveSection(id, s.id, 1)}
								>
									<svg
										aria-hidden="true"
										width="12"
										height="12"
										viewBox="0 0 12 12"
										fill="none"
										stroke="currentColor"
										stroke-width="1.8"
										stroke-linecap="round"
										stroke-linejoin="round"
									>
										<path d="M2 4l4 4 4-4" />
									</svg>
								</button>
								<button
									type="button"
									class="icon"
									aria-label={`Take away the section ${s.name}`}
									onclick={() => removeSection(s)}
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
							</li>
						{/each}
					</ol>
				</Panel>
			{/if}
		</div>
	</div>
{:else if found.ready}
	<PageHeader kicker="projects" title="No such project">
		<TaskViews current="projects" />
	</PageHeader>
	<p class="goal">
		This project is not here. It may have been deleted.
		<a href={resolve('/tasks/projects')}>See all projects</a>
	</p>
{/if}

<style>
	.goal {
		max-width: 640px;
		margin: 8px 0 18px;
		color: var(--ink-2);
		font-size: 15px;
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
		flex: 1.7 1 520px;
	}
	.side {
		flex: 1 1 320px;
	}
	.toggle {
		min-height: 28px;
		padding: 0 6px;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-decoration: underline;
	}
	.add {
		border-top: 1px solid var(--line-3);
	}
	.add:first-child {
		border-top: 0;
	}
	.add input {
		display: block;
		width: 100%;
		min-height: 46px;
		padding: 0 14px 0 48px;
		border: 0;
		background: transparent;
	}
	.strip {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 14px;
		padding: 8px 14px;
		border: 1px dashed var(--dash);
		border-radius: var(--radius);
		color: var(--ink-2);
	}
	.strip input {
		flex: 1 1 200px;
		min-width: 0;
		min-height: 36px;
		border: 0;
		background: transparent;
	}
	.about {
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
		font-size: 24px;
		line-height: 1.25;
		font-weight: 600;
	}
	textarea {
		display: block;
		width: 100%;
		margin-top: 8px;
		padding: 6px 0;
		border: 0;
		border-bottom: 1px solid var(--line-3);
		border-radius: 0;
		background: transparent;
		color: var(--ink-2);
		resize: vertical;
	}
	.tiles {
		display: flex;
		gap: 8px;
		margin-top: 14px;
	}
	.tiles > div {
		flex: 1;
		min-width: 0;
		padding: 8px 10px;
		border: 1px solid var(--line-2);
		border-radius: var(--radius-s);
	}
	.num {
		font-size: 26px;
		line-height: 1.1;
		font-weight: 600;
	}
	.cap {
		margin-top: 2px;
		font-size: 11px;
		color: var(--muted);
	}
	.fields {
		display: flex;
		flex-direction: column;
		gap: 10px;
		margin: 14px 0;
	}
	.field {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 36px;
	}
	.k {
		flex: 0 0 72px;
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.field input {
		min-height: 32px;
		padding: 0 8px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.tags {
		flex: 1;
		min-width: 0;
		font-size: 13px;
		color: var(--tags-mid);
	}
	.chips {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 4px 8px;
	}
	.note {
		font-size: 12px;
		color: var(--muted);
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 16px;
	}
	.order {
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.order li {
		display: flex;
		align-items: center;
		gap: 6px;
		min-height: 46px;
		padding: 0 8px 0 14px;
		border-top: 1px solid var(--line-3);
	}
	.order li:first-child {
		border-top: 0;
	}
	.order input {
		flex: 1;
		min-width: 0;
		min-height: 36px;
		padding: 0;
		border: 0;
		background: transparent;
	}
	.icon {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		padding: 0;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
		color: var(--ink);
	}
	.icon:disabled {
		opacity: 0.35;
	}
</style>
