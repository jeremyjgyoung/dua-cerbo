// Every space with what it holds, and the one that is open.
// The sidebar, the Spaces screen and the Shared screen all ask through here.

import { SPACES_SQL, SPACE_TABLES, type SpaceRow } from '#lib/data/spaces.js';
import { liveQuery } from '#lib/db/live.svelte.js';

/** Call while a component is being set up. */
export function liveSpaces(): {
	readonly rows: SpaceRow[];
	readonly open: SpaceRow | undefined;
	readonly others: SpaceRow[];
} {
	const spaces = liveQuery<SpaceRow>(SPACES_SQL, () => [], SPACE_TABLES);
	const open = $derived(spaces.rows.find((s) => s.open));
	const others = $derived(spaces.rows.filter((s) => !s.open));
	return {
		get rows() {
			return spaces.rows;
		},
		get open() {
			return open;
		},
		get others() {
			return others;
		}
	};
}
