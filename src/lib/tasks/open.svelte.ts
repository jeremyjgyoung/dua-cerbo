// Which to-dos show their steps. The choice lasts while the app is open,
// so a list looks the same when you come back to it.

import { SvelteMap } from 'svelte/reactivity';
import type { TodoRow } from '#lib/data/tasks.js';

const chosen = new SvelteMap<string, boolean>();

/** A short list of open steps is shown. A long one, or a finished one, starts closed. */
const startsOpen = (t: TodoRow) => t.done_at === null && t.steps <= 6;

export const steps = {
	isOpen: (t: TodoRow): boolean => chosen.get(t.id) ?? startsOpen(t),
	isShut: (t: TodoRow): boolean => !(chosen.get(t.id) ?? startsOpen(t)),
	toggle(t: TodoRow): void {
		chosen.set(t.id, !steps.isOpen(t));
	},
	show(id: string): void {
		chosen.set(id, true);
	}
};
