import { describe, expect, it } from 'vitest';
import { count } from './words';

describe('count', () => {
	it('adds an "s" for any number but one', () => {
		expect(count(1, 'item')).toBe('1 item');
		expect(count(0, 'item')).toBe('0 items');
		expect(count(3, 'day')).toBe('3 days');
	});

	it('takes the word for more than one when it is given', () => {
		expect(count(1, 'person', 'people')).toBe('1 person');
		expect(count(2, 'person', 'people')).toBe('2 people');
	});
});
