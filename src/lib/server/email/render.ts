import { JSDOM } from 'jsdom';
import { extract } from '../extract.ts';
import { prepareSummary } from '../feeds/summary.ts';

export const EMAIL_EXTRACTOR = 'email@1';
export const EMAIL_FULL_EXTRACTOR = 'email-full@1';
export const EMAIL_TEXT_EXTRACTOR = 'email-text@1';

/** Readability must keep at least this share of the words, or the whole body is used instead. */
const MIN_KEPT_WORDS = 0.5;

export type RenderedEmail = {
	html: string;
	text: string;
	wordCount: number;
	excerpt: string;
	leadImage: string | null;
	extractor: string;
};

const HIDDEN_STYLE =
	/display\s*:\s*none|visibility\s*:\s*hidden|mso-hide\s*:\s*all|max-height\s*:\s*0(?:px)?\s*(?:;|$)|opacity\s*:\s*0\s*(?:;|$)|font-size\s*:\s*0(?:px)?\s*(?:;|$)/i;

function dimension(element: Element, name: 'width' | 'height'): number | null {
	const style = element.getAttribute('style') ?? '';
	const fromStyle = new RegExp(
		`(?:^|;)\\s*${name}\\s*:\\s*(\\d+(?:\\.\\d+)?)(?:px)?\\s*(?:;|$)`,
		'i'
	);
	const raw = element.getAttribute(name) ?? fromStyle.exec(style)?.[1] ?? null;
	if (raw === null) return null;
	const value = Number.parseFloat(raw);
	return Number.isFinite(value) ? value : null;
}

function isTrackingPixel(image: Element): boolean {
	const width = dimension(image, 'width');
	const height = dimension(image, 'height');
	if (width !== null && height !== null) return width <= 3 && height <= 3;
	return (width ?? height ?? Infinity) <= 1;
}

function toDiv(document: Document, element: Element): void {
	const div = document.createElement('div');
	while (element.firstChild) div.append(element.firstChild);
	element.replaceWith(div);
}

/** Layout tables have no header cells and either say so or hold a single column. */
function isLayoutTable(table: HTMLTableElement): boolean {
	if (table.querySelector('th')) return false;
	if (table.getAttribute('role') === 'presentation') return true;
	return [...table.rows].every((row) => row.cells.length <= 1);
}

function unwrapTable(document: Document, table: HTMLTableElement): void {
	const rows = [...table.rows];
	const cells = rows.flatMap((row) => [...row.cells]);
	const sections = [...table.tBodies, table.tHead, table.tFoot].filter(
		(section): section is HTMLTableSectionElement => section !== null
	);
	for (const element of [...cells, ...rows, ...sections, table]) toDiv(document, element);
}

/**
 * Newsletter HTML is built from layout tables and carries hidden preheader text and tracking
 * pixels. This runs before sanitizing, because the sanitizer drops the styles it relies on.
 */
function preClean(document: Document): void {
	for (const element of [...document.body.querySelectorAll('[hidden], [style]')]) {
		if (element.hasAttribute('hidden') || HIDDEN_STYLE.test(element.getAttribute('style') ?? '')) {
			element.remove();
		}
	}

	for (const image of [...document.body.querySelectorAll('img')]) {
		const src = image.getAttribute('src')?.trim().toLowerCase() ?? '';
		// Inline `cid:` parts are not kept in v1, and an image without a source would render empty.
		if (src === '' || src.startsWith('cid:') || isTrackingPixel(image)) image.remove();
	}

	// Descendants come after their ancestors in document order, so reversing unwraps inside-out.
	for (const table of [...document.body.querySelectorAll('table')].reverse()) {
		if (isLayoutTable(table)) unwrapTable(document, table);
	}

	for (const element of [...document.body.querySelectorAll('style, script')]) element.remove();
}

function escapeHtml(value: string): string {
	return value.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
}

/** Plain-text mail: paragraphs on blank lines, bare URLs turned into links. */
function textToHtml(text: string): string {
	return text
		.replace(/\r\n?/g, '\n')
		.split(/\n{2,}/)
		.map((paragraph) => paragraph.trim())
		.filter(Boolean)
		.map((paragraph) => {
			const linked = escapeHtml(paragraph).replace(
				/https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g,
				(url) => `<a href="${url}">${url}</a>`
			);
			return `<p>${linked.replaceAll('\n', '<br>')}</p>`;
		})
		.join('\n');
}

function wordsIn(text: string): number {
	return text.split(/\s+/).filter(Boolean).length;
}

function fromText(text: string, baseUrl: string): RenderedEmail {
	const summary = prepareSummary(textToHtml(text), baseUrl);
	return { ...summary, leadImage: null, extractor: EMAIL_TEXT_EXTRACTOR };
}

function fromHtml(html: string, baseUrl: string): RenderedEmail {
	const dom = new JSDOM(html, { url: baseUrl });
	try {
		const { document } = dom.window;
		preClean(document);

		const body = document.body.innerHTML;
		const bodyWords = wordsIn(document.body.textContent ?? '');
		const page = `<!doctype html><html><body>${body}</body></html>`;

		try {
			const article = extract(baseUrl, page, EMAIL_EXTRACTOR);
			if (article.wordCount >= bodyWords * MIN_KEPT_WORDS) {
				return {
					html: article.contentHtml,
					text: article.text,
					wordCount: article.wordCount,
					excerpt: article.excerpt,
					leadImage: article.leadImage,
					extractor: EMAIL_EXTRACTOR
				};
			}
		} catch {
			// Readability found no article: newsletters often are not one. Keep the whole body.
		}

		return { ...prepareSummary(body, baseUrl), leadImage: null, extractor: EMAIL_FULL_EXTRACTOR };
	} finally {
		dom.window.close();
	}
}

/**
 * Turns a parsed message into sanitized article HTML. HTML mail goes through the one extractor
 * (Readability, then DOMPurify) after pre-cleaning, and falls back to the whole body when
 * Readability would discard most of it. `extractor` records which path produced the result.
 */
export function renderEmail(
	parts: { html?: string; text?: string },
	baseUrl: string
): RenderedEmail {
	if (parts.html?.trim()) {
		const rendered = fromHtml(parts.html, baseUrl);
		if (rendered.text) return rendered;
	}
	if (parts.text?.trim()) return fromText(parts.text, baseUrl);

	return {
		html: '<p><em>This message has no readable content.</em></p>',
		text: '',
		wordCount: 0,
		excerpt: '',
		leadImage: null,
		extractor: EMAIL_TEXT_EXTRACTOR
	};
}
