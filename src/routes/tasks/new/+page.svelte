<script lang="ts">
	// New to-do: one quiet card. A large title, five details, one line that says where it goes.
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { actions } from '#lib/actions.js';
	import {
		CHECKLISTS_SQL,
		CHECKLIST_TABLES,
		THINGS_SQL,
		type ChecklistRow,
		type ThingRow
	} from '#lib/data/checklists.js';
	import { PROJECT_CHOICES_SQL, PROJECT_TABLES, projectSlug } from '#lib/data/projects.js';
	import { TODAY_SQL, TODO_TABLES, todayParams, type TodoRow } from '#lib/data/tasks.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { clock } from '#lib/utils/clock.svelte.js';
	import { addDays, durationText, isoWeekday, longDay, shortDay } from '#lib/utils/dates.js';

	const today = $derived(clock.today);
	const todos = liveQuery<TodoRow>(TODAY_SQL, () => todayParams(today), TODO_TABLES);

	const projects = liveQuery<{ id: string; title: string }>(
		PROJECT_CHOICES_SQL,
		() => [],
		PROJECT_TABLES
	);
	// Opened from a project's screen: the to-do goes into that project and waits there.
	let projectId = $state(page.url.searchParams.get('project') ?? '');
	const project = $derived(projects.rows.find((p) => p.id === projectId));

	let title = $state('');
	let when = $state(page.url.searchParams.get('project') ? 'someday' : 'today'); // 'today', 'tomorrow', 'someday' or a date
	let time = $state('');
	let estimate = $state('');
	let tagText = $state('');
	let repeat = $state(page.url.searchParams.get('repeat') ?? '');
	let saving = $state(false);
	let problem = $state('');
	// A checklist can give the steps. The to-do is then a use of that checklist.
	const checklists = liveQuery<ChecklistRow>(CHECKLISTS_SQL, () => [], CHECKLIST_TABLES);
	let listId = $state('');
	const fromList = $derived(checklists.rows.find((c) => c.id === listId));
	const listThings = liveQuery<ThingRow>(THINGS_SQL, () => [listId], CHECKLIST_TABLES);
	function pickList(id: string) {
		listId = listId === id ? '' : id;
		if (listId && !title.trim()) title = checklists.rows.find((c) => c.id === id)?.title ?? '';
	}

	// Steps typed here are added under the new to-do.
	let steps = $state<string[]>([]);
	let draft = $state('');
	function stepKey(e: KeyboardEvent) {
		if (e.key !== 'Enter') return;
		// Enter in this field adds a step. It does not add the to-do.
		e.preventDefault();
		const name = draft.trim();
		if (!name) return;
		steps = [...steps, name];
		draft = '';
	}

	const day = $derived(
		when === 'today'
			? today
			: when === 'tomorrow'
				? addDays(today, 1)
				: when === 'someday'
					? null
					: when
	);
	const isHabit = $derived(repeat !== '');
	const tags = $derived(
		tagText
			.split(/[\s,]+/)
			.map((t) => t.replace(/^#/, '').toLowerCase())
			.filter(Boolean)
	);
	const repeatRule = $derived(repeat === 'weekly' ? `weekly:${isoWeekday(today)}` : repeat || null);

	const planned = $derived(todos.rows.length);
	const minutes = $derived(todos.rows.reduce((sum, t) => sum + (t.duration_min ?? 0), 0));
	const where = $derived.by(() => {
		if (isHabit) return 'Goes to your habits. It shows in the tracker from today.';
		if (project && day === null)
			return `Goes into ${project.title}. It waits there until you give it a day.`;
		if (project)
			return `Goes into ${project.title}, and to ${day === today ? 'today' : longDay(day!)}.`;
		if (day === null) return 'Goes to someday. It stays out of your week until you pick it.';
		if (day === today) {
			const add = Number(estimate) || 0;
			return `Goes to today${time ? ' at ' + time : ''}. ${planned + 1} planned, ${durationText(minutes + add)}.`;
		}
		return `Goes to ${longDay(day)}${time ? ' at ' + time : ''}. Today does not change.`;
	});
	const stepLine = $derived.by(() => {
		if (isHabit) return '';
		if (fromList)
			return ` Its steps are a copy of ${fromList.title}. Changing them does not change the checklist.`;
		if (steps.length === 0) return '';
		return ` It is done when its ${steps.length === 1 ? 'step is' : `${steps.length} steps are`} done.`;
	});

	const command = $derived.by(() => {
		const parts = ['/to-do', title.trim().toLowerCase() || 'what needs doing'];
		if (project && !isHabit) parts.push('+' + projectSlug(project.title));
		for (const t of tags) parts.push('#' + t);
		if (estimate)
			parts.push(Number(estimate) % 60 === 0 ? `${Number(estimate) / 60}h` : `${estimate}m`);
		if (time) parts.push(time);
		if (isHabit)
			parts.push(repeat === 'daily' ? 'every day' : repeat === 'weekdays' ? 'weekdays' : 'weekly');
		else if (when === 'tomorrow' || when === 'someday') parts.push(when);
		return parts.join(' ');
	});

	const nextDays = $derived([2, 3, 4, 5, 6].map((n) => addDays(today, n)));

	async function add(e: SubmitEvent) {
		e.preventDefault();
		const name = title.trim();
		if (!name || saving) return;
		saving = true;
		problem = '';
		if (fromList && !isHabit) {
			// A to-do made from a checklist: its steps are the things, and typed steps are added for this time.
			const useId = await actions.useChecklist(fromList.id, {
				title: name,
				day,
				time: time || null,
				projectId: project?.id
			});
			if (!useId) {
				// The checklist has no things, or it was deleted in another tab.
				saving = false;
				problem = `${fromList.title} has nothing on it, so there are no steps to copy.`;
				return;
			}
			if (tags.length || estimate) {
				// Tags typed here are added to the ones the checklist gives. They do not replace them.
				const fromTags = (fromList.tags ?? '').split(' ').filter(Boolean);
				await actions.updateTodo(useId, {
					duration_min: Number(estimate) || undefined,
					tags: tags.length ? [...new Set([...fromTags, ...tags])] : undefined
				});
			}
			const extra = draft.trim() ? [...steps, draft.trim()] : steps;
			for (const s of extra) await actions.addForThisTime(useId, s, '');
			await goto(resolve('/tasks/checklists/use/[id]', { id: useId }));
			return;
		}
		const id = await actions.add({
			kind: 'todo',
			title: name,
			tags,
			day: isHabit ? today : day,
			time: time || null,
			durationMin: Number(estimate) || null,
			repeat: repeatRule,
			projectId: isHabit ? null : project?.id
		});
		if (!isHabit) {
			const pending = draft.trim() ? [...steps, draft.trim()] : steps;
			for (const s of pending) await actions.addStep(id, s);
		}
		await goto(
			isHabit
				? resolve('/tasks/habits') + `?habit=${id}`
				: project
					? resolve('/tasks/projects/[id]', { id: project.id }) + `?item=${id}`
					: resolve('/tasks') + `?item=${id}`
		);
	}
</script>

<div class="page" data-area="tasks">
	<div class="top">
		<h1 class="mono">TASKS / NEW TO-DO</h1>
		<a href={resolve('/tasks')}>Back to Tasks</a>
	</div>

	<form class="card" onsubmit={add}>
		<div class="strip mono"><span class="square" aria-hidden="true"></span>task / new</div>
		<div class="body">
			<label class="sr-only" for="n-title">What needs doing?</label>
			<!-- svelte-ignore a11y_autofocus -->
			<input
				id="n-title"
				class="title serif"
				type="text"
				placeholder="What needs doing?"
				autocomplete="off"
				autofocus
				bind:value={title}
			/>

			<div class="details">
				<label class="pill">
					<span class="k mono">WHEN</span>
					<select bind:value={when} disabled={isHabit}>
						<option value="today">Today</option>
						<option value="tomorrow">Tomorrow</option>
						{#each nextDays as d (d)}<option value={d}>{shortDay(d)}</option>{/each}
						<option value="someday">Someday</option>
					</select>
				</label>
				<label class="pill" class:unset={!time}>
					<span class="k mono">TIME</span>
					<input type="time" bind:value={time} disabled={when === 'someday' && !isHabit} />
				</label>
				<label class="pill" class:unset={!estimate}>
					<span class="k mono">ESTIMATE</span>
					<select bind:value={estimate}>
						<option value="">None</option>
						{#each [5, 10, 15, 30, 45, 60, 90, 120] as m (m)}<option value={String(m)}>
								{m < 60 ? `${m} min` : `${m / 60} h`}
							</option>{/each}
					</select>
				</label>
				<label class="pill" class:unset={tags.length === 0}>
					<span class="k mono">TAGS</span>
					<input
						class="mono tags"
						type="text"
						placeholder="#tag"
						autocomplete="off"
						autocapitalize="off"
						bind:value={tagText}
					/>
				</label>
				{#if projects.rows.length}
					<label class="pill" class:unset={!project}>
						<span class="k mono">IN</span>
						<select bind:value={projectId} disabled={isHabit}>
							<option value="">No project</option>
							{#each projects.rows as p (p.id)}<option value={p.id}>{p.title}</option>{/each}
						</select>
					</label>
				{/if}
				<label class="pill" class:unset={!isHabit}>
					<span class="k mono">REPEATS</span>
					<select bind:value={repeat}>
						<option value="">Never</option>
						<option value="daily">Every day</option>
						<option value="weekdays">Weekdays</option>
						<option value="weekly">Every week</option>
					</select>
				</label>
			</div>

			{#if !isHabit}
				<div class="steps">
					<div class="steps-k mono" id="n-steps">
						STEPS{steps.length + (fromList?.things ?? 0)
							? ` · ${steps.length + (fromList?.things ?? 0)}`
							: ''}
					</div>
					{#if steps.length}
						<ul aria-labelledby="n-steps">
							{#each steps as s, i (i)}
								<li>
									<span class="box" aria-hidden="true"></span>
									<span class="step-name">{s}</span>
									<button
										type="button"
										class="x"
										aria-label={`Take off the step ${s}`}
										onclick={() => (steps = steps.filter((_, j) => j !== i))}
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
						</ul>
					{/if}
					{#if fromList}
						<ul class="from-list" aria-label={`The things of ${fromList.title}`}>
							{#each listThings.rows as t (t.id)}
								<li>
									<span class="box" aria-hidden="true"></span><span class="step-name">
										{t.name}
									</span>
								</li>
							{/each}
						</ul>
					{/if}
					<label class="sr-only" for="n-step">Add a step</label>
					<input
						id="n-step"
						class="step-add"
						type="text"
						placeholder="Add a step, then Enter"
						autocomplete="off"
						bind:value={draft}
						onkeydown={stepKey}
					/>
					{#if checklists.rows.length}
						<div class="lists">
							<span id="n-lists">Or fill the steps from a checklist:</span>
							<div role="group" aria-labelledby="n-lists">
								{#each checklists.rows as c (c.id)}
									<button
										type="button"
										class="btn small"
										class:solid={c.id === listId}
										class:quiet={c.id !== listId}
										aria-pressed={c.id === listId}
										disabled={c.things === 0}
										onclick={() => pickList(c.id)}
									>
										{c.title} · {c.things}
									</button>
								{/each}
							</div>
						</div>
					{/if}
				</div>
			{/if}

			<p class="where"><span class="square" aria-hidden="true"></span>{where}{stepLine}</p>
			{#if problem}<p class="where" role="alert">{problem}</p>{/if}

			<div class="buttons">
				<button type="submit" class="btn solid" disabled={title.trim() === '' || saving}>
					{isHabit ? 'Add habit' : 'Add to-do'}<span class="key mono">↵</span>
				</button>
				<a class="cancel" href={resolve('/tasks')}>Cancel</a>
			</div>
		</div>
	</form>

	<p class="fast">Faster, from any screen: <span class="mono">{command}</span></p>
</div>

<style>
	.page {
		max-width: 720px;
		margin: 0 auto;
	}
	.steps {
		margin-top: 24px;
	}
	.steps-k {
		font-size: 11px;
		letter-spacing: 0.06em;
		color: var(--muted);
	}
	.steps ul {
		margin: 4px 0 0;
		padding: 0;
		list-style: none;
	}
	.steps li {
		display: flex;
		align-items: center;
		gap: 10px;
		min-height: 44px;
		border-bottom: 1px solid var(--line-3);
	}
	.box {
		flex: 0 0 16px;
		height: 16px;
		border: 1.5px solid var(--hollow);
		border-radius: 4px;
	}
	.step-name {
		flex: 1;
		min-width: 0;
	}
	.x {
		display: flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		padding: 0;
		border: 0;
		border-radius: var(--radius-xs);
		background: none;
		color: var(--ink-2);
	}
	.steps .from-list li {
		color: var(--ink-2);
	}
	.lists {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 6px 12px;
		margin-top: 14px;
		color: var(--ink-2);
	}
	.lists div {
		display: flex;
		flex-wrap: wrap;
		gap: 4px;
	}
	.step-add {
		display: block;
		width: 100%;
		min-height: 44px;
		padding: 0 0 0 26px;
		border: 0;
		border-bottom: 1px solid var(--line);
		border-radius: 0;
		background: transparent;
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
		margin-top: 56px;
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
		background: var(--tasks-tint);
		color: var(--tasks-dark);
		font-size: 12px;
	}
	.square {
		flex: 0 0 9px;
		width: 9px;
		height: 9px;
		border-radius: 2px;
		background: var(--tasks);
	}
	.body {
		padding: 28px 28px 24px;
	}
	.title {
		display: block;
		width: 100%;
		min-height: 56px;
		padding: 0 0 8px;
		border: 0;
		border-bottom: 2px solid var(--tasks);
		border-radius: 0;
		background: transparent;
		font-size: 32px;
		font-weight: 600;
		outline: none;
	}
	.title::placeholder {
		color: var(--hollow);
		font-weight: 400;
	}
	.details {
		display: flex;
		flex-wrap: wrap;
		gap: 8px;
		margin-top: 24px;
	}
	.pill {
		display: inline-flex;
		flex-direction: column;
		justify-content: center;
		gap: 2px;
		min-height: 52px;
		padding: 6px 12px;
		border: 1px solid var(--line);
		border-radius: var(--radius-s);
		background: var(--panel);
	}
	.pill.unset {
		border-style: dashed;
		border-color: var(--dash);
	}
	.pill:focus-within {
		outline: 2px solid var(--ink);
		outline-offset: 2px;
	}
	.k {
		font-size: 10px;
		letter-spacing: 0.08em;
		color: var(--muted);
	}
	.pill select,
	.pill input {
		min-width: 0;
		padding: 0;
		border: 0;
		background: transparent;
		font-weight: 500;
		outline: none;
	}
	.pill .tags {
		width: 120px;
		font-size: 13px;
		color: var(--tags-mid);
	}
	.where {
		display: flex;
		align-items: center;
		gap: 10px;
		margin-top: 24px;
		color: var(--ink-2);
	}
	.where .square {
		flex-basis: 8px;
		width: 8px;
		height: 8px;
	}
	.buttons {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 8px 12px;
		margin-top: 28px;
	}
	.buttons .btn {
		min-height: 44px;
		padding: 0 18px;
	}
	.key {
		font-size: 12px;
		font-weight: 400;
	}
	.fast {
		margin: 16px 2px 0;
		font-size: 13px;
		color: var(--muted);
	}
	.fast .mono {
		font-size: 12px;
		color: var(--ink);
	}
	@media (max-width: 560px) {
		.card {
			margin-top: 20px;
		}
		.body {
			padding: 20px 16px;
		}
		.title {
			font-size: 26px;
		}
	}
</style>
