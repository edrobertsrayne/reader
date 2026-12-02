import { describe, expect, it } from 'vitest';
import { safeRedirectTarget } from './redirect.ts';

describe('safeRedirectTarget', () => {
	it('keeps plain app paths, including their query and hash', () => {
		expect(safeRedirectTarget('/')).toBe('/');
		expect(safeRedirectTarget('/bookmarklet')).toBe('/bookmarklet');
		expect(safeRedirectTarget('/save?url=https%3A%2F%2Fexample.com%2Fa')).toBe(
			'/save?url=https%3A%2F%2Fexample.com%2Fa'
		);
		expect(safeRedirectTarget('/item/abc?sel=x#top')).toBe('/item/abc?sel=x#top');
	});

	it('falls back to the inbox for values that could leave the app', () => {
		expect(safeRedirectTarget(null)).toBe('/');
		expect(safeRedirectTarget('')).toBe('/');
		expect(safeRedirectTarget('https://evil.example/login')).toBe('/');
		expect(safeRedirectTarget('//evil.example/login')).toBe('/');
		expect(safeRedirectTarget('/\\evil.example/login')).toBe('/');
		expect(safeRedirectTarget('javascript:alert(1)')).toBe('/');
		expect(safeRedirectTarget(' /bookmarklet')).toBe('/');
	});
});
