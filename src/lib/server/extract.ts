import { JSDOM } from 'jsdom';
import { Readability } from '@mozilla/readability';
import createDOMPurify from 'dompurify';
import readabilityPackage from '@mozilla/readability/package.json' with { type: 'json' };

export const EXTRACTOR = `readability@${readabilityPackage.version}`;

export class ExtractionError extends Error {}

export type ExtractedArticle = {
	title: string;
	byline: string | null;
	siteName: string;
	excerpt: string;
	leadImage: string | null;
	contentHtml: string;
	text: string;
	wordCount: number;
	extractor: string;
	publishedAt: Date | null;
};

function timestamp(value: string | null | undefined): Date | null {
	if (!value) return null;
	const date = new Date(value);
	return Number.isNaN(date.getTime()) ? null : date;
}

/** Shortens `value` to roughly `limit` characters without cutting a word in half. */
export function clip(value: string, limit: number): string {
	const text = value.replace(/\s+/g, ' ').trim();
	if (text.length <= limit) return text;

	const cut = text.slice(0, limit);
	const space = cut.lastIndexOf(' ');
	return `${space > limit * 0.6 ? cut.slice(0, space) : cut}…`;
}

function replaceIframes(root: ParentNode, document: Document, baseUrl: string): void {
	for (const iframe of [...root.querySelectorAll('iframe')]) {
		const source = iframe.getAttribute('src') ?? '';
		let href: string | null = null;
		try {
			const resolved = new URL(source, baseUrl);
			if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
				href = resolved.href;
			}
		} catch {
			// A broken embed has no reachable link.
		}

		const link = document.createElement('a');
		link.textContent = href ?? 'Embedded content';
		if (href) link.href = href;
		link.rel = 'noopener noreferrer nofollow';
		iframe.replaceWith(link);
	}
}

function absolute(value: string | null, baseUrl: string): string | null {
	if (!value) return null;
	try {
		const url = new URL(value, baseUrl);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

function imageSource(value: string | null, baseUrl: string): string | null {
	if (!value) return null;
	if (value.trim().toLowerCase().startsWith('data:')) return value;
	return absolute(value, baseUrl);
}

function absolutizeSrcset(value: string, baseUrl: string): string {
	return value
		.split(',')
		.map((candidate) => {
			const [source, ...descriptor] = candidate.trim().split(/\s+/);
			const resolved = imageSource(source, baseUrl);
			return resolved ? [resolved, ...descriptor].join(' ') : candidate.trim();
		})
		.join(', ');
}

const FORBID_TAGS = [
	'script',
	'style',
	'form',
	'input',
	'button',
	'select',
	'textarea',
	'option',
	'object',
	'embed',
	'link',
	'meta',
	'base'
];
const FORBID_ATTR = ['style'];
const ADD_ATTR = ['referrerpolicy', 'loading', 'decoding'];

/**
 * The one sanitizer for article and feed HTML: absolutizes links and images, turns embeds into
 * links, stops images sending a referrer, and applies the single DOMPurify policy.
 */
export function sanitizeArticleHtml(html: string, document: Document, baseUrl: string): string {
	const window = document.defaultView;
	if (!window) throw new ExtractionError('The page could not be sanitized');

	const container = document.createElement('div');
	container.innerHTML = html;

	for (const anchor of [...container.querySelectorAll('a[href]')]) {
		const href = absolute(anchor.getAttribute('href'), baseUrl);
		if (href) anchor.setAttribute('href', href);
	}

	for (const image of [...container.querySelectorAll('img')]) {
		const src = imageSource(image.getAttribute('src'), baseUrl);
		if (src) image.setAttribute('src', src);
		else image.removeAttribute('src');

		const srcset = image.getAttribute('srcset');
		if (srcset) image.setAttribute('srcset', absolutizeSrcset(srcset, baseUrl));

		image.setAttribute('referrerpolicy', 'no-referrer');
		image.setAttribute('loading', 'lazy');
		image.setAttribute('decoding', 'async');
	}

	replaceIframes(container, document, baseUrl);

	const purify = createDOMPurify(window);
	return purify.sanitize(container.innerHTML, {
		FORBID_TAGS,
		FORBID_ATTR,
		ADD_ATTR,
		KEEP_CONTENT: false
	});
}

/** Feed summaries are sanitized by the same path; this is the tag they record in item_content. */
export const FEED_SUMMARY_EXTRACTOR = 'feed-summary@1';

function headingId(text: string, index: number): string {
	const slug = text
		.toLowerCase()
		.normalize('NFKD')
		.replace(/[^a-z0-9\s-]/g, '')
		.trim()
		.replace(/\s+/g, '-');
	return slug || `section-${index}`;
}

/**
 * The one extractor: Readability on jsdom, then DOMPurify. Scripts, styles, forms and event
 * handlers are removed, iframes become links, and images stop sending a referrer.
 */
export function extract(
	url: string,
	html: string,
	extractor: string = EXTRACTOR
): ExtractedArticle {
	const dom = new JSDOM(html, { url });
	const { document } = dom.window;

	try {
		// Readability drops iframes outright, so turn them into links first; the embed stays
		// reachable without ever running third-party code.
		const readableDocument = document.cloneNode(true) as Document;
		replaceIframes(readableDocument, document, url);

		const article = new Readability(readableDocument, {
			charThreshold: 0,
			keepClasses: false
		}).parse();

		if (!article) throw new ExtractionError('Could not find an article on that page');

		const textContent = (article.textContent ?? '').replace(/\s+/g, ' ').trim();
		if (!textContent) throw new ExtractionError('The article had no readable text');

		const container = document.createElement('div');
		container.innerHTML = article.content ?? '';

		const clean = sanitizeArticleHtml(container.innerHTML, document, url);

		const cleanContainer = document.createElement('div');
		cleanContainer.innerHTML = clean;

		// Heading ids are assigned after sanitizing: DOMPurify drops ids that would clobber a
		// document property (`title`, `images`, `links`, `fonts`), which used to empty the Contents
		// tab for those headings.
		const usedIds = new Map<string, number>();
		for (const heading of [...cleanContainer.querySelectorAll('h2, h3')]) {
			const text = heading.textContent?.trim() ?? '';
			if (!text) continue;
			let id = headingId(text, usedIds.size + 1);
			const count = usedIds.get(id) ?? 0;
			usedIds.set(id, count + 1);
			if (count > 0) id = `${id}-${count + 1}`;
			heading.setAttribute('id', id);
		}

		// The reader shows the lead image and byline in its own header, so drop the copies that
		// Readability kept at the top of the article body.
		const leadImageElement = cleanContainer.querySelector('img');
		const leadImage = leadImageElement?.getAttribute('src') ?? null;
		if (leadImageElement) {
			const figure = leadImageElement.closest('figure');
			if (figure) figure.remove();
			else leadImageElement.remove();
		}

		const rawByline =
			article.byline
				?.trim()
				.toLowerCase()
				.replace(/^by\s+/, '') ?? '';
		if (rawByline) {
			for (const paragraph of [...cleanContainer.querySelectorAll('p')]) {
				const text =
					paragraph.textContent
						?.trim()
						.toLowerCase()
						.replace(/^by\s+/, '') ?? '';
				if (text !== rawByline) continue;
				paragraph.remove();
				break;
			}
		}

		const words = textContent.split(/\s+/).filter(Boolean);
		const description =
			document.querySelector('meta[name="description"]')?.getAttribute('content') ??
			document.querySelector('meta[property="og:description"]')?.getAttribute('content') ??
			'';
		const siteName =
			article.siteName?.trim() ||
			document.querySelector('meta[property="og:site_name"]')?.getAttribute('content')?.trim() ||
			new URL(url).hostname;

		return {
			title: article.title?.trim() || document.title.trim() || new URL(url).hostname,
			byline: article.byline?.trim() || null,
			siteName,
			excerpt: clip(article.excerpt || textContent, 220) || clip(description, 220),
			leadImage,
			contentHtml: cleanContainer.innerHTML,
			text: textContent,
			wordCount: words.length,
			extractor,
			publishedAt: timestamp(article.publishedTime)
		};
	} finally {
		dom.window.close();
	}
}
