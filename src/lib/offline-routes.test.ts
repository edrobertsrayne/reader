import { describe, expect, it } from 'vitest';
import { offlineUrlFor } from './offline-routes.ts';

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
