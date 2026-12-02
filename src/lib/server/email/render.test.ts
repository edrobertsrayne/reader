import { readFileSync } from 'node:fs';
import PostalMime from 'postal-mime';
import { describe, expect, it } from 'vitest';
import { renderEmail } from './render.ts';

function fixture(name: string): Buffer {
	return readFileSync(new URL(`./fixtures/${name}`, import.meta.url));
}

describe('renderEmail', () => {
	it('cleans a table-layout newsletter down to its article', async () => {
		const parsed = await PostalMime.parse(fixture('newsletter.eml'));
		const rendered = renderEmail(parsed, 'https://dispatch.example.org');

		expect(rendered.extractor).toMatch(/^email(-full)?@1$/);
		expect(rendered.text).toContain('Most outages come from novelty');
		// Hidden preheader, tracking pixel, cid image and layout tables are all gone.
		expect(rendered.html).not.toContain('Preheader teaser');
		expect(rendered.html).not.toContain('track.example.org');
		expect(rendered.html).not.toContain('cid:');
		expect(rendered.html).not.toContain('<table');
		// Relative links resolve against the sender's site.
		expect(rendered.html).toContain('href="https://dispatch.example.org/42"');
	});

	it('keeps content images and stops them sending a referrer', async () => {
		const parsed = await PostalMime.parse(fixture('newsletter.eml'));
		const rendered = renderEmail(parsed, 'https://dispatch.example.org');

		const all = rendered.html + (rendered.leadImage ?? '');
		expect(all).toContain('https://dispatch.example.org/hero.png');
		if (rendered.html.includes('hero.png')) expect(rendered.html).toContain('no-referrer');
	});

	it('keeps real data tables', () => {
		const rendered = renderEmail(
			{
				html: `<p>Scores this week, listed below for everyone who asked about the league.</p>
<table><thead><tr><th>Team</th><th>Pts</th></tr></thead><tbody><tr><td>Reds</td><td>7</td></tr></tbody></table>`
			},
			'https://example.org'
		);
		expect(rendered.html).toContain('<table');
		expect(rendered.text).toContain('Reds');
	});

	it('renders a text-only message as paragraphs with linked URLs', async () => {
		const parsed = await PostalMime.parse(fixture('plain.eml'));
		const rendered = renderEmail(parsed, 'https://letters.example.org');

		expect(rendered.extractor).toBe('email-text@1');
		expect(rendered.html).toContain('<a href="https://letters.example.org/one"');
		// Markup in plain text is escaped, never interpreted.
		expect(rendered.html).toContain('&lt;not a tag&gt;');
		expect(rendered.html.match(/<p>/g)).toHaveLength(2);
	});

	it('falls back to the text part when the HTML has no readable text', () => {
		const rendered = renderEmail(
			{ html: '<div style="display:none">hidden</div>', text: 'Visible fallback text' },
			'https://example.org'
		);
		expect(rendered.text).toBe('Visible fallback text');
	});
});
