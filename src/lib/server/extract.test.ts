import { describe, expect, it } from 'vitest';
import { extract, extractPdf, ExtractionError } from './extract.ts';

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

/** Builds a one-page PDF with Helvetica text runs, each `[text, size, x, y]`. */
function pdf(runs: Array<[string, number, number, number]>, info = ''): Uint8Array {
	const stream = runs
		.map(([text, size, x, y]) => `BT /F1 ${size} Tf ${x} ${y} Td (${text}) Tj ET`)
		.join('\n');
	const objects = [
		'<< /Type /Catalog /Pages 2 0 R >>',
		'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
		'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
		`<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`,
		'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
		`<< ${info} >>`
	];

	let body = '%PDF-1.4\n';
	const offsets: number[] = [];
	objects.forEach((object, index) => {
		offsets.push(body.length);
		body += `${index + 1} 0 obj\n${object}\nendobj\n`;
	});
	const xref = body.length;
	body += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
	body += offsets.map((offset) => `${String(offset).padStart(10, '0')} 00000 n \n`).join('');
	body += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 6 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
	return new TextEncoder().encode(body);
}

describe('extractPdf', () => {
	const url = 'https://www.example.org/uploads/Home-Truths.pdf';

	it('lays out the text and records the PDF extractor', async () => {
		const article = await extractPdf(
			url,
			pdf(
				[
					['Home Truths', 24, 72, 760],
					['Key findings', 14, 72, 720],
					['Children in overcrowded homes', 10, 72, 700],
					['fall behind their peers <b>.', 10, 72, 688]
				],
				'/Author (A. Researcher) /Subject (Housing and attainment)'
			)
		);

		expect(article.title).toBe('Home Truths');
		expect(article.byline).toBe('A. Researcher');
		expect(article.siteName).toBe('www.example.org');
		expect(article.excerpt).toBe('Housing and attainment');
		expect(article.extractor).toMatch(/^pdf\.js@\d/);
		// The cover title is shown in the reader header, so it is not repeated in the body.
		expect(article.contentHtml).not.toContain('Home Truths');
		expect(article.contentHtml).toContain('<h3 id="key-findings">Key findings</h3>');
		expect(article.contentHtml).toContain(
			'<p>Children in overcrowded homes fall behind their peers &lt;b&gt;.</p>'
		);
		expect(article.wordCount).toBe(11);
	});

	it('prefers the title in the document information', async () => {
		const article = await extractPdf(
			url,
			pdf([['Some body text.', 10, 72, 700]], '/Title (Home Truths: housing and learning)')
		);
		expect(article.title).toBe('Home Truths: housing and learning');
	});

	it('fails clearly for PDFs without text and for files that are not PDFs', async () => {
		await expect(extractPdf(url, pdf([]))).rejects.toThrow(/no text to read/);
		await expect(
			extractPdf(url, new TextEncoder().encode('%PDF-1.4 not really'))
		).rejects.toBeInstanceOf(ExtractionError);
	});
});
