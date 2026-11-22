// To-dos and their steps as a tree. Pure functions: the screens give them rows and get rows back.

import { MAX_LEVELS, type TodoRow } from './tasks';

export interface TreeNode {
	todo: TodoRow;
	kids: TreeNode[];
}

/** One line of a list that shows to-dos with their steps under them. */
export interface TreeRow {
	todo: TodoRow;
	/** 0 for a to-do at the top of the list, 1 for its steps, 2 for theirs. */
	depth: number;
	hasSteps: boolean;
	/** True when its steps are shown under it. */
	open: boolean;
}

/**
 * Puts each step under the to-do it belongs to.
 * `tops` are the rows of a list. `steps` are all the steps under them, in the order to show them.
 * A row that is also a step of another row in the same list is shown once, under that row.
 */
export function buildTree(tops: readonly TodoRow[], steps: readonly TodoRow[]): TreeNode[] {
	const byParent = new Map<string, TodoRow[]>();
	for (const s of steps) {
		if (!s.parent_id) continue;
		const list = byParent.get(s.parent_id);
		if (list) list.push(s);
		else byParent.set(s.parent_id, [s]);
	}
	const below = new Set(steps.map((s) => s.id));
	const make = (todo: TodoRow, depth: number): TreeNode => ({
		todo,
		kids:
			depth >= MAX_LEVELS - 1 ? [] : (byParent.get(todo.id) ?? []).map((k) => make(k, depth + 1))
	});
	return tops.filter((t) => !below.has(t.id)).map((t) => make(t, 0));
}

/** The tree as the lines of a list. The steps of a to-do are left out when `isShut` says so. */
export function flatten(
	nodes: readonly TreeNode[],
	isShut: (todo: TodoRow) => boolean = () => false
): TreeRow[] {
	const out: TreeRow[] = [];
	const walk = (list: readonly TreeNode[], depth: number) => {
		for (const n of list) {
			const hasSteps = n.kids.length > 0;
			const open = hasSteps && !isShut(n.todo);
			out.push({ todo: n.todo, depth, hasSteps, open });
			if (open) walk(n.kids, depth + 1);
		}
	};
	walk(nodes, 0);
	return out;
}

/** Every to-do in the tree, at any depth. */
export function allNodes(nodes: readonly TreeNode[]): TreeNode[] {
	return nodes.flatMap((n) => [n, ...allNodes(n.kids)]);
}

/** "1 of 3": how many of a to-do's own steps are done. Empty for a to-do without steps. */
export const stepCount = (t: TodoRow): string =>
	t.steps > 0 ? `${t.steps_done} of ${t.steps}` : '';
