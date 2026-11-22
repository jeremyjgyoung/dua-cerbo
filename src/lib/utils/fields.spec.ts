import { describe, expect, it } from 'vitest';
import { changedTags, tagLine } from './fields';

describe('the tags field', () => {
	it('shows the stored tags with a # each', () => {
		expect(tagLine('home work')).toBe('#home #work');
		expect(tagLine(null)).toBe('');
	});

	it('gives the new tags when they changed', () => {
		expect(changedTags('#home, #Trip', 'home work')).toEqual(['home', 'trip']);
		expect(changedTags('', 'home')).toEqual([]);
		expect(changedTags('#home', null)).toEqual(['home']);
	});

	it('gives nothing when only the order or the writing changed', () => {
		expect(changedTags('#work #home', 'home work')).toBeNull();
		expect(changedTags('work, HOME home', 'home work')).toBeNull();
		expect(changedTags('  ', null)).toBeNull();
	});
});
