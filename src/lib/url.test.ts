import { describe, expect, it } from 'vitest';
import { chooseCanonicalUrl, normalizeUrl, tryNormalizeUrl } from './url.ts';

describe('normalizeUrl', () => {
	it('strips tracking parameters but keeps useful ones', () => {
		expect(
			normalizeUrl(
				'https://example.com/story?utm_source=news&utm_medium=email&fbclid=abc&id=42&ref=home'
			)
		).toBe('https://example.com/story?id=42&ref=home');
	});

	it('drops the fragment', () => {
		expect(normalizeUrl('https://example.com/story#section-two')).toBe('https://example.com/story');
	});

	it('ignores a trailing slash on the path', () => {
		expect(normalizeUrl('https://example.com/story/')).toBe('https://example.com/story');
		expect(normalizeUrl('https://example.com/story')).toBe('https://example.com/story');
		expect(normalizeUrl('https://example.com/')).toBe('https://example.com/');
	});

	it('lower-cases the scheme and host but not the path', () => {
		expect(normalizeUrl('HTTPS://Example.COM/Some/Path')).toBe('https://example.com/Some/Path');
	});

	it('adds a scheme to a bare host', () => {
		expect(normalizeUrl('example.com/story')).toBe('https://example.com/story');
	});

	it('removes a default port and an empty query', () => {
		expect(normalizeUrl('https://example.com:443/story?')).toBe('https://example.com/story');
	});

	it('rejects non-http schemes and malformed input', () => {
		expect(tryNormalizeUrl('mailto:owner@example.com')).toBeNull();
		expect(tryNormalizeUrl('javascript:alert(1)')).toBeNull();
		expect(tryNormalizeUrl('http://')).toBeNull();
		expect(() => normalizeUrl('not a url at all')).toThrow();
	});
});

describe('chooseCanonicalUrl', () => {
	it('uses a relative canonical link resolved against the fetched URL', () => {
		expect(chooseCanonicalUrl('https://example.com/mobile/story', '/story/')).toBe(
			'https://example.com/story'
		);
	});

	it('normalizes the canonical link itself', () => {
		expect(
			chooseCanonicalUrl(
				'https://example.com/mobile/story',
				'https://EXAMPLE.com/story/?utm_source=rss#top'
			)
		).toBe('https://example.com/story');
	});

	it('falls back to the fetched URL when there is no usable canonical link', () => {
		expect(chooseCanonicalUrl('https://example.com/story/', '')).toBe('https://example.com/story');
		expect(chooseCanonicalUrl('https://example.com/story', 'javascript:alert(1)')).toBe(
			'https://example.com/story'
		);
		expect(chooseCanonicalUrl('https://example.com/story', 'http:')).toBe(
			'https://example.com/story'
		);
	});

	it('returns the normalized fetched URL when the base is malformed', () => {
		expect(tryNormalizeUrl('https://example.com/story')).toBe('https://example.com/story');
		expect(chooseCanonicalUrl('not a url', 'https://example.com/story')).toBe(
			'https://example.com/story'
		);
	});
});
