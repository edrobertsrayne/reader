import { describe, expect, it } from 'vitest';
import { menuHref } from './link-menu.ts';

const BASE = 'https://site.com/a/b';

describe('menuHref', () => {
	it('keeps an absolute https href', () => {
		expect(menuHref('https://a.com/x', BASE)).toBe('https://a.com/x');
	});

	it('keeps an absolute http href', () => {
		expect(menuHref('http://a.com/x', BASE)).toBe('http://a.com/x');
	});

	it('resolves a root-relative href against the article URL', () => {
		expect(menuHref('/x', BASE)).toBe('https://site.com/x');
	});

	it('resolves a path-relative href against the article URL', () => {
		expect(menuHref('../x', BASE)).toBe('https://site.com/x');
	});

	it('trims the raw href before resolving it', () => {
		expect(menuHref('  https://a.com/x  ', BASE)).toBe('https://a.com/x');
	});

	it('ignores a missing, empty or whitespace-only href', () => {
		expect(menuHref(null, BASE)).toBeNull();
		expect(menuHref('', BASE)).toBeNull();
		expect(menuHref('   ', BASE)).toBeNull();
	});

	it('ignores in-page anchors', () => {
		expect(menuHref('#section', BASE)).toBeNull();
	});

	it('ignores any protocol other than http(s)', () => {
		expect(menuHref('mailto:a@b.c', BASE)).toBeNull();
		expect(menuHref('javascript:alert(1)', BASE)).toBeNull();
		expect(menuHref('tel:+123', BASE)).toBeNull();
		expect(menuHref('ftp://a.com/x', BASE)).toBeNull();
	});

	it('ignores an href that cannot be parsed', () => {
		expect(menuHref('http://', BASE)).toBeNull();
	});

	it('ignores an href it cannot resolve when the base URL is unusable', () => {
		expect(menuHref('/x', 'not a url')).toBeNull();
	});
});
