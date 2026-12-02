// Opening another space from the screen. One function does it, so the sidebar, the Spaces
// screen and the timer all change space the same way.

import { tick } from 'svelte';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';
import { openSpace } from '#lib/data/spaces.js';
import { db } from '#lib/db/index.js';
import { settled } from '#lib/db/live.svelte.js';
import { listRoute } from './paths';

let busy = $state(false);
let turn = $state(0);

export const spaceSwitch = {
	/** True while the screen is changing to another space. The app shell hides the screen meanwhile. */
	get busy() {
		return busy;
	},
	/** Goes up by one each time another space is opened. The app shell starts the screen again then. */
	get turn() {
		return turn;
	},
	/**
	 * Opens a space. The screen stays in the same area, without what was open there, unless
	 * `href` says where to go (the timer's to-do, for one).
	 */
	async to(id: string, href?: string): Promise<void> {
		if (busy) return;
		busy = true;
		try {
			const route = listRoute(page.route.id);
			const target = href ?? (route.includes('[') ? page.url.pathname : resolve(route as '/'));
			if (!(await openSpace(db(), id))) return;
			turn++;
			await goto(target);
			// Show the screen when the answers about the new space are there, not before.
			await tick();
			await Promise.race([settled(), new Promise((done) => setTimeout(done, 300))]);
		} finally {
			busy = false;
		}
	}
};
