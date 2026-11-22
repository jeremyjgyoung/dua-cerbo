import { describe, expect, it } from 'vitest';
import { movedBy } from './order';

describe('moving one place in a list', () => {
	it('swaps with the neighbour and leaves the list it was given alone', () => {
		const list = ['a', 'b', 'c'];
		expect(movedBy(list, 0, 1)).toEqual(['b', 'a', 'c']);
		expect(movedBy(list, 2, -1)).toEqual(['a', 'c', 'b']);
		expect(list).toEqual(['a', 'b', 'c']);
	});

	it('gives nothing at either end or for an entry that is not there', () => {
		expect(movedBy(['a', 'b'], 0, -1)).toBeNull();
		expect(movedBy(['a', 'b'], 1, 1)).toBeNull();
		expect(movedBy(['a', 'b'], -1, 1)).toBeNull();
		expect(movedBy([], 0, 1)).toBeNull();
	});
});
