// Where the app goes when another space is opened.

/**
 * The screen to show after another space was opened: the same area, without the thing that
 * was open in it. That thing (a project, a checklist in use, a tag) is in the space that was
 * left. `routeId` is the route as SvelteKit names it, such as '/tasks/projects/[id]'.
 */
export function listRoute(routeId: string | null): string {
	if (!routeId) return '/';
	const at = routeId.indexOf('/[');
	if (at < 0) return routeId;
	// A person is the same in every space, so a person's screen stays.
	if (routeId.startsWith('/people/')) return routeId;
	if (routeId.startsWith('/tasks/checklists/')) return '/tasks/checklists';
	return routeId.slice(0, at) || '/';
}
