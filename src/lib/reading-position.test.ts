import { describe, expect, it } from 'vitest';
import { restoreScrollTop, scrollProgress } from './reading-position.ts';

describe('scrollProgress', () => {
	it('maps the scroll offset onto 0..1', () => {
		expect(scrollProgress(0, 2000, 1000)).toBe(0);
		expect(scrollProgress(500, 2000, 1000)).toBe(0.5);
		expect(scrollProgress(1000, 2000, 1000)).toBe(1);
	});

	it('clamps an offset past the end to 1', () => {
		expect(scrollProgress(1200, 2000, 1000)).toBe(1);
	});

	it('returns 0 when the element cannot scroll', () => {
		expect(scrollProgress(0, 800, 1000)).toBe(0);
		expect(scrollProgress(300, 800, 800)).toBe(0);
	});
});

describe('restoreScrollTop', () => {
	it('returns the stored offset', () => {
		expect(restoreScrollTop(0, 2000, 1000)).toBe(0);
		expect(restoreScrollTop(0.5, 2000, 1000)).toBe(500);
		expect(restoreScrollTop(1, 2000, 1000)).toBe(1000);
	});

	it('returns 0 when the element cannot scroll', () => {
		expect(restoreScrollTop(0.5, 800, 1000)).toBe(0);
	});

	it('returns 0 for a missing or negative progress', () => {
		expect(restoreScrollTop(Number.NaN, 2000, 1000)).toBe(0);
		expect(restoreScrollTop(-0.2, 2000, 1000)).toBe(0);
	});

	it('clamps a progress above 1 to the end', () => {
		expect(restoreScrollTop(1.5, 2000, 1000)).toBe(1000);
	});

	it('round trips with scrollProgress', () => {
		for (const offset of [0, 250, 999]) {
			expect(restoreScrollTop(scrollProgress(offset, 2000, 1000), 2000, 1000)).toBeCloseTo(
				offset,
				10
			);
		}
	});
});
