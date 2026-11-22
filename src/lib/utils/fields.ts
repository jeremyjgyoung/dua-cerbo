// Helpers for the fields in a detail panel: each saves when you leave it.

import { parseTags } from '#lib/data/items.js';
import { splitWords } from '#lib/data/refs.js';

/** Enter in a one-line field leaves it, and leaving it saves it. */
export function blurOnEnter(e: KeyboardEvent): void {
	if (e.key === 'Enter') (e.currentTarget as HTMLElement).blur();
}

/** The text in the field an event came from. */
export const fieldText = (e: Event): string =>
	(e.currentTarget as HTMLInputElement | HTMLTextAreaElement).value;

/** An item's tags ("a b", as a query gives them) as the text of a tags field ("#a #b"). */
export const tagLine = (tags: string | null): string =>
	splitWords(tags)
		.map((t) => '#' + t)
		.join(' ');

/**
 * The tags typed in a field, or null when they are the tags the item already has.
 * The order they were typed in and a tag typed twice do not count as a change.
 */
export function changedTags(text: string, stored: string | null): string[] | null {
	const tags = parseTags(text).sort();
	return tags.join(' ') === splitWords(stored).sort().join(' ') ? null : tags;
}
