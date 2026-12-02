import { describe, expect, it } from 'vitest';
import { bookmarkletSource } from './bookmarklet.ts';

describe('bookmarkletSource', () => {
	it('bakes in the app origin and opens the save popup with the current URL', () => {
		const source = bookmarkletSource('https://reader.example');

		expect(source.startsWith('javascript:')).toBe(true);
		expect(source).toContain(
			'"https://reader.example/save?url="+encodeURIComponent(location.href)'
		);
		expect(source).toContain("'reader-save'");
		expect(source).toContain('width=460');
	});

	it('normalises a trailing slash on the origin', () => {
		expect(bookmarkletSource('http://localhost:5173/')).toContain(
			'"http://localhost:5173/save?url="'
		);
	});
});
