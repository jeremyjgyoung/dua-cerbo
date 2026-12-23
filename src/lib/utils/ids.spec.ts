import { describe, expect, it } from 'vitest';
import { newId } from './ids';

describe('newId', () => {
	it('gives IDs that sort by the time they were made', () => {
		expect(newId(1000) < newId(2000)).toBe(true);
	});

	it('keeps the order of IDs made within one millisecond', () => {
		const ids = Array.from({ length: 200 }, () => newId(5000));
		expect([...ids].sort()).toEqual(ids);
		expect(new Set(ids).size).toBe(200);
		for (const id of ids) expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab]/);
	});
});
