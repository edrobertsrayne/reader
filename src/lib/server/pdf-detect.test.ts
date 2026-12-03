import { describe, expect, it } from 'vitest';
import { isPdfContentType, isPdfUrl } from './pdf-detect.ts';

describe('isPdfUrl', () => {
	it.each([
		'https://example.com/a.pdf',
		'https://example.com/paper/A.PDF',
		'https://example.com/a.pdf?x=1',
		'https://example.com/a.pdf#p=2'
	])('is true for %s', (url) => {
		expect(isPdfUrl(url)).toBe(true);
	});

	it.each([
		'https://example.com/a.pdf.html',
		'https://example.com/pdf',
		'https://example.com/a.pdfx',
		'https://example.com/?file=a.pdf',
		'not a url'
	])('is false for %s', (url) => {
		expect(isPdfUrl(url)).toBe(false);
	});
});

describe('isPdfContentType', () => {
	it.each([
		'application/pdf',
		'Application/PDF',
		'application/pdf; charset=binary',
		' application/pdf '
	])('is true for %s', (contentType) => {
		expect(isPdfContentType(contentType)).toBe(true);
	});

	it.each([null, undefined, '', 'text/html', 'application/x-pdf-ish'])(
		'is false for %s',
		(contentType) => {
			expect(isPdfContentType(contentType)).toBe(false);
		}
	);
});
