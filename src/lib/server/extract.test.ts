import { describe, expect, it } from 'vitest';
import { extract } from './extract.ts';

const filler = `
<p>The quiet web is not a place so much as a pace. It is the difference between a page that wants your attention and a page that merely has something to say.</p>
<p>A good reading view removes the scaffolding of the site around the words: the navigation, the newsletter prompts, the cookie banners.</p>
<p>We built this fixture to exercise that path end to end. It is deliberately ordinary and needs no browser extension.</p>
<p>The measure of success is simple: the words survive, the scripts do not, and the shape of the page stays calm.</p>`;

function page(headings: string[]): string {
	const sections = headings
		.map(
			(heading) => `<h2>${heading}</h2>${filler}<p>A paragraph about ${heading.toLowerCase()}.</p>`
		)
		.join('');
	return `<!doctype html><html><head><title>A Long Read</title></head><body><article><h1>A Long Read</h1>${filler}${sections}</article></body></html>`;
}

describe('extract', () => {
	it('keeps stable ids on headings whose slug clashes with a document property', () => {
		const article = extract(
			'https://example.com/headings',
			page(['Images', 'Links', 'Title', 'Fonts'])
		);

		for (const slug of ['images', 'links', 'title', 'fonts']) {
			expect(article.contentHtml).toContain(`id="${slug}"`);
		}
	});
});
