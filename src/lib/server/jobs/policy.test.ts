import { describe, expect, it } from 'vitest';
import { MAX_ATTEMPTS, nextRetryDelay } from './policy.ts';

describe('nextRetryDelay', () => {
	it('grows the delay after each failed attempt', () => {
		const first = nextRetryDelay(1);
		const second = nextRetryDelay(2);

		expect(first).toBeTypeOf('number');
		expect(second).toBeTypeOf('number');
		expect(second!).toBeGreaterThan(first!);
	});

	it('gives up after the attempt limit', () => {
		expect(MAX_ATTEMPTS).toBeGreaterThan(1);
		expect(nextRetryDelay(MAX_ATTEMPTS)).toBeNull();
		expect(nextRetryDelay(MAX_ATTEMPTS + 1)).toBeNull();
	});
});
