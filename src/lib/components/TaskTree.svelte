<script lang="ts">
	// A list of to-dos with their steps shown under them.
	// The list gives the top rows; this component asks for the steps and draws the tree.
	import { tick } from 'svelte';
	import { actions } from '#lib/actions.js';
	import { STEPS_SQL, TODO_TABLES, stepsParams, type TodoRow } from '#lib/data/tasks.js';
	import { buildTree, flatten } from '#lib/data/tree.js';
	import { liveQuery } from '#lib/db/live.svelte.js';
	import { steps as openSteps } from '#lib/tasks/open.svelte.js';
	import TaskRow from './TaskRow.svelte';

	let {
		todos,
		linkTo,
		selectedId = null,
		showDay = false,
		hideProject = false
	}: {
		todos: readonly TodoRow[];
		linkTo: (id: string) => string;
		selectedId?: string | null;
		showDay?: boolean;
		hideProject?: boolean;
	} = $props();

	const below = liveQuery<TodoRow>(
		STEPS_SQL,
		() => stepsParams(todos.map((t) => t.id)),
		TODO_TABLES
	);
	const rows = $derived(flatten(buildTree(todos, below.rows), openSteps.isShut));

	let tree: HTMLElement;
	const MOVES = ['ArrowRight', 'ArrowLeft', 'ArrowUp', 'ArrowDown'];

	/**
	 * Alt + right arrow puts the row under the row above it at the same level.
	 * Alt + left arrow takes a step one level out. (Tab stays free for moving between controls.)
	 * Alt + up or down arrow moves the row among the rows beside it, where the list keeps the
	 * order you give it: steps, and the to-dos of a project.
	 */
	async function onkeydown(e: KeyboardEvent) {
		if (!e.altKey || !MOVES.includes(e.key)) return;
		const el = (e.target as HTMLElement).closest<HTMLElement>('[data-todo]');
		const index = rows.findIndex((r) => r.todo.id === el?.dataset.todo);
		if (index < 0) return;
		e.preventDefault();
		const row = rows[index];
		if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
			const id = row.todo.id;
			if (!(await actions.moveTodo(id, e.key === 'ArrowUp' ? -1 : 1))) return;
			// The row was drawn again in its new place: put the cursor back on it.
			await tick();
			await new Promise((drawn) => requestAnimationFrame(drawn));
			tree.querySelector<HTMLElement>(`[data-todo="${id}"] a`)?.focus();
			return;
		}
		if (e.key === 'ArrowLeft') {
			void actions.nestOut(row.todo.id);
			return;
		}
		for (let i = index - 1; i >= 0; i--) {
			if (rows[i].depth < row.depth) return;
			if (rows[i].depth === row.depth) {
				openSteps.show(rows[i].todo.id);
				void actions.nestUnder(row.todo.id, rows[i].todo.id);
				return;
			}
		}
	}
</script>

<!-- svelte-ignore a11y_no_static_element_interactions -->
<div class="tree" bind:this={tree} {onkeydown}>
	{#each rows as r (r.todo.id)}
		<TaskRow
			todo={r.todo}
			href={linkTo(r.todo.id)}
			selected={r.todo.id === selectedId}
			{showDay}
			{hideProject}
			tree
			depth={r.depth}
			hasSteps={r.hasSteps}
			open={r.open}
			ontoggle={() => openSteps.toggle(r.todo)}
		/>
	{/each}
</div>

<style>
	.tree :global(.row:first-child) {
		border-top: 0;
	}
</style>
