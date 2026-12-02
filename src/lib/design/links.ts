// Where an item opens. One place decides it, so every list links the same way.

import { resolve } from '$app/paths';
import { areaById, kindOf, type ItemKind } from './kinds';

/** A custom tracker, selected on its screen. */
export const trackerHref = (id: string): string => resolve('/trackers/custom') + `?tracker=${id}`;

export function itemHref(item: { kind: ItemKind; id: string; day?: string | null }): string {
	switch (item.kind) {
		case 'todo':
			return resolve('/tasks') + `?item=${item.id}`;
		case 'note':
			return resolve('/notes') + `?note=${item.id}`;
		case 'saved':
			return resolve('/media') + `?item=${item.id}`;
		case 'journal':
			return resolve('/journal') + (item.day ? `?day=${item.day}` : '');
		case 'project':
			return resolve('/tasks/projects/[id]', { id: item.id });
		case 'buy':
			return resolve('/tasks/buy') + `?item=${item.id}`;
		case 'grocery':
			return resolve('/tasks/grocery') + `?item=${item.id}`;
		case 'event':
			// The week of its day, with the event open beside it.
			return resolve('/calendar') + `?${item.day ? `week=${item.day}&` : ''}event=${item.id}`;
		case 'capture':
			return resolve('/inbox') + `?item=${item.id}`;
		case 'tracker':
			return trackerHref(item.id);
		case 'checklist':
			return resolve('/tasks/checklists') + `?list=${item.id}`;
		default:
			return resolve(areaById(kindOf(item.kind).area).route as '/');
	}
}
