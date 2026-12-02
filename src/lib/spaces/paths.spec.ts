import { describe, expect, it } from 'vitest';
import { listRoute } from './paths';

describe('the screen after another space is opened', () => {
	it('is the same screen when the screen is a list', () => {
		expect(listRoute('/')).toBe('/');
		expect(listRoute('/notes')).toBe('/notes');
		expect(listRoute('/tasks/grocery')).toBe('/tasks/grocery');
		expect(listRoute(null)).toBe('/');
	});

	it('is the list above, when one thing of the other space was open', () => {
		expect(listRoute('/tasks/projects/[id]')).toBe('/tasks/projects');
		expect(listRoute('/tasks/checklists/use/[id]')).toBe('/tasks/checklists');
		expect(listRoute('/tags/[name]')).toBe('/tags');
	});

	it('keeps the screen of a person, who is the same in every space', () => {
		expect(listRoute('/people/[handle]')).toBe('/people/[handle]');
	});
});
