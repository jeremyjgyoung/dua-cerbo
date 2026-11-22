// Changing an order one step at a time.

/**
 * The list with the entry at `from` moved one place earlier (-1) or later (1).
 * Null when there is no such entry or it is already at that end.
 */
export function movedBy<T>(list: readonly T[], from: number, by: -1 | 1): T[] | null {
	const to = from + by;
	if (from < 0 || from >= list.length || to < 0 || to >= list.length) return null;
	const next = [...list];
	[next[from], next[to]] = [next[to], next[from]];
	return next;
}
