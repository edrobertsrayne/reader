import { describe, expect, it } from 'vitest';
import { offlineUrlFor, shouldRerouteOffline } from './offline-routes.ts';

function url(path: string): URL {
	return new URL(`http://localhost${path}`);
}

describe('offlineUrlFor', () => {
	it('maps an item URL to the offline reader for that item', () => {
		expect(offlineUrlFor(url('/item/abc'))).toBe('/offline?id=abc');
	});

	it('keeps the id percent-encoded', () => {
		expect(offlineUrlFor(url('/item/a%20b'))).toBe('/offline?id=a%20b');
	});

	it('maps every other path to the offline list', () => {
		for (const path of ['/', '/saved', '/feeds/x', '/login', '/item', '/items/abc', '/item/a/b']) {
			expect(offlineUrlFor(url(path)), path).toBe('/offline');
		}
	});
});

describe('shouldRerouteOffline', () => {
	const origin = 'http://localhost';

	it('reroutes an internal page', () => {
		expect(shouldRerouteOffline({ url: url('/saved'), type: 'link' }, origin)).toBe(true);
	});

	it('reroutes an internal item opened from the command palette', () => {
		expect(shouldRerouteOffline({ url: url('/item/abc'), type: 'goto' }, origin)).toBe(true);
	});

	it('leaves an external link to the browser', () => {
		const external = new URL('https://example.com/article');
		expect(shouldRerouteOffline({ url: external, type: 'link' }, origin)).toBe(false);
	});

	it('does not cancel a leave navigation such as a reload', () => {
		expect(shouldRerouteOffline({ url: url('/saved'), type: 'leave' }, origin)).toBe(false);
	});

	it('does not reroute a navigation that already targets the offline page', () => {
		expect(shouldRerouteOffline({ url: url('/offline?id=abc'), type: 'goto' }, origin)).toBe(false);
	});
});
