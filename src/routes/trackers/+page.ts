// Trackers has no screen of its own. Its link opens the first kind of tracker.
import { redirect } from '@sveltejs/kit';
import { resolve } from '$app/paths';
import type { PageLoad } from './$types';

export const load: PageLoad = () => {
	redirect(307, resolve('/trackers/habits'));
};
