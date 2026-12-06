import { describe, expect, it } from 'vitest';
import { pollBackoffMs } from './policy.ts';

describe('pollBackoffMs', () => {
	const HOUR = 60 * 60 * 1000;

	it('grows 1h, 2h, 4h and so on', () => {
		expect([1, 2, 3, 4, 5].map(pollBackoffMs)).toEqual(
			[1, 2, 4, 8, 16].map((hours) => hours * HOUR)
		);
	});

	it('caps at 24 hours', () => {
		expect(pollBackoffMs(6)).toBe(24 * HOUR);
		expect(pollBackoffMs(40)).toBe(24 * HOUR);
	});
});
