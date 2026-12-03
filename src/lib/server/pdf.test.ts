import { describe, expect, it } from 'vitest';
import {
	layoutPdf,
	looksLikePdf,
	mayBePdf,
	titleFromPdfUrl,
	usablePdfTitle,
	type PdfTextItem
} from './pdf.ts';

/** One text run per line, from the top of an A4 page down. */
function page(lines: Array<[text: string, size: number, gap?: number, x?: number]>): PdfTextItem[] {
	let y = 800;
	return lines.map(([str, fontSize, gap = fontSize * 1.2, x = 72]) => {
		y -= gap;
		return { str, x, y, width: str.length * fontSize * 0.5, fontSize, hasEOL: true };
	});
}

describe('PDF detection', () => {
	it('recognises PDFs by content type or by their header', () => {
		expect(looksLikePdf('application/pdf', '')).toBe(true);
		expect(looksLikePdf('application/octet-stream', '%PDF-1.7\n')).toBe(true);
		expect(looksLikePdf(null, new TextEncoder().encode('\n\n%PDF-1.4'))).toBe(true);
		expect(looksLikePdf('text/html', '<html>%PDF in prose</html>'.slice(0, 6))).toBe(false);
	});

	it('only applies the PDF size cap to responses that say they are PDFs', () => {
		const url = new URL('https://example.com/report.pdf');
		expect(mayBePdf('application/pdf; charset=binary', new URL('https://example.com/a'))).toBe(
			true
		);
		expect(mayBePdf('application/octet-stream', url)).toBe(true);
		expect(mayBePdf(null, url)).toBe(true);
		expect(mayBePdf('text/html', url)).toBe(false);
		expect(mayBePdf('application/octet-stream', new URL('https://example.com/a.zip'))).toBe(false);
	});
});

describe('layoutPdf', () => {
	it('joins wrapped lines into paragraphs and finds headings by size', () => {
		const { blocks, titleCandidate } = layoutPdf([
			page([
				['Home Truths', 24, 40],
				['Introduction', 14, 40],
				['Housing shapes how children learn, and the effect is', 10],
				['larger than many expect. This report sets out why.', 10],
				['A second paragraph starts after a clear gap.', 10, 24]
			])
		]);

		expect(titleCandidate).toBe('Home Truths');
		expect(blocks.map(({ kind, text }) => [kind, text])).toEqual([
			['h2', 'Home Truths'],
			['h3', 'Introduction'],
			[
				'p',
				'Housing shapes how children learn, and the effect is larger than many expect. This report sets out why.'
			],
			['p', 'A second paragraph starts after a clear gap.']
		]);
	});

	it('rejoins hyphenated words and continues sentences across pages', () => {
		const { blocks } = layoutPdf([
			page([['The survey covered every region of the coun-', 10]]),
			page([['try in the spring term.', 10]])
		]);

		expect(blocks.map((block) => block.text)).toEqual([
			'The survey covered every region of the country in the spring term.'
		]);
	});

	it('starts a paragraph at an indented first line', () => {
		const { blocks } = layoutPdf([
			page([
				['This paragraph ends here.', 10],
				['This one is indented.', 10, 12, 90]
			])
		]);

		expect(blocks).toHaveLength(2);
	});

	it('drops page numbers and running headers', () => {
		const pages = ['First', 'Second', 'Third', 'Fourth'].map((word, index) =>
			page([
				['Sutton Trust | Home Truths', 8],
				[`${word} page body text has no ending`, 10, 30],
				[`and the ${word.toLowerCase()} page carries on`, 10],
				[String(index + 1), 8, 30]
			])
		);
		const { blocks } = layoutPdf(pages);
		const text = blocks.map((block) => block.text).join(' ');

		expect(text).not.toContain('Sutton Trust');
		expect(text).not.toMatch(/\b[1-4]$/);
		expect(text).toContain('First page body text');
	});

	it('treats a larger-type sentence as a paragraph, not a heading', () => {
		const { blocks } = layoutPdf([
			page([
				['A lead paragraph set in larger type that ends with a full stop.', 13],
				['Body text follows in the usual size and runs on.', 10, 30],
				['More body text so this size is the body size.', 10]
			])
		]);

		expect(blocks[0].kind).toBe('p');
	});

	it('treats a large pull quote as a paragraph', () => {
		const { blocks } = layoutPdf([
			page([
				['“Housing is too often missing from the picture”', 16],
				['Body text follows in the usual size and runs on', 10, 30],
				['so that this size is clearly the body size', 10]
			])
		]);

		expect(blocks[0].kind).toBe('p');
	});

	it('strips dot leaders from contents entries', () => {
		const { blocks } = layoutPdf([
			page([
				['Executive summary ........................ 4', 10],
				['Findings . . . . . . . . 9', 10, 30]
			])
		]);

		expect(blocks.map((block) => block.text)).toEqual(['Executive summary 4', 'Findings 9']);
	});

	it('returns nothing for a PDF without text', () => {
		expect(layoutPdf([[], []])).toEqual({ blocks: [], titleCandidate: null });
	});
});

describe('PDF titles', () => {
	it('ignores titles left behind by authoring tools', () => {
		expect(usablePdfTitle('Microsoft Word - draft v3.docx')).toBeNull();
		expect(usablePdfTitle('report-final.indd')).toBeNull();
		expect(usablePdfTitle('  ')).toBeNull();
		expect(usablePdfTitle('Home Truths: housing and attainment')).toBe(
			'Home Truths: housing and attainment'
		);
	});

	it('derives a title from the file name', () => {
		expect(
			titleFromPdfUrl('https://www.suttontrust.com/wp-content/uploads/2026/11/Home-Truths.pdf')
		).toBe('Home Truths');
		expect(titleFromPdfUrl('https://example.com/')).toBeNull();
	});
});
