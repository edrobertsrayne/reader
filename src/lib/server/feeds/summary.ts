import { JSDOM } from 'jsdom';
import createDOMPurify from 'dompurify';
import { clip } from '../extract.ts';

export type PreparedSummary = {
	html: string;
	text: string;
	wordCount: number;
	excerpt: string;
};

function absolute(value: string | null, baseUrl: string): string | null {
	if (!value) return null;
	try {
		const url = new URL(value, baseUrl);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

function absolutizeSrcset(value: string, baseUrl: string): string {
	return value
		.split(',')
		.map((candidate) => {
			const [source, ...descriptor] = candidate.trim().split(/\s+/);
			const resolved = absolute(source, baseUrl);
			return resolved ? [resolved, ...descriptor].join(' ') : candidate.trim();
		})
		.join(', ');
}

/**
 * Feed content is third-party HTML. This applies the same sanitizing policy as article extraction,
 * makes relative links absolute against the feed/site URL, and returns the text and excerpt the
 * inbox needs.
 */
export function prepareSummary(html: string, baseUrl: string): PreparedSummary {
	if (!html.trim()) return { html: '', text: '', wordCount: 0, excerpt: '' };

	const dom = new JSDOM(`<!doctype html><body><div id="feed-root">${html}</div></body>`, {
		url: baseUrl
	});
	const { document, window } = dom.window;

	try {
		const root = document.getElementById('feed-root');
		if (!root) return { html: '', text: '', wordCount: 0, excerpt: '' };

		for (const iframe of [...root.querySelectorAll('iframe')]) {
			const source = iframe.getAttribute('src');
			const href = absolute(source, baseUrl);
			const link = document.createElement('a');
			link.textContent = href ?? 'Embedded content';
			if (href) link.href = href;
			link.rel = 'noopener noreferrer nofollow';
			iframe.replaceWith(link);
		}

		for (const anchor of [...root.querySelectorAll('a[href]')]) {
			const href = absolute(anchor.getAttribute('href'), baseUrl);
			if (href) anchor.setAttribute('href', href);
		}

		for (const image of [...root.querySelectorAll('img')]) {
			const src = absolute(image.getAttribute('src'), baseUrl);
			if (src) image.setAttribute('src', src);
			else image.removeAttribute('src');

			const srcset = image.getAttribute('srcset');
			if (srcset) image.setAttribute('srcset', absolutizeSrcset(srcset, baseUrl));

			image.setAttribute('referrerpolicy', 'no-referrer');
			image.setAttribute('loading', 'lazy');
			image.setAttribute('decoding', 'async');
		}

		const purify = createDOMPurify(window);
		const clean = purify.sanitize(root.innerHTML, {
			FORBID_TAGS: [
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
			],
			FORBID_ATTR: ['style'],
			ADD_ATTR: ['referrerpolicy', 'loading', 'decoding'],
			KEEP_CONTENT: false
		});

		const container = document.createElement('div');
		container.innerHTML = clean;
		const text = (container.textContent ?? '').replace(/\s+/g, ' ').trim();
		const wordCount = text ? text.split(/\s+/).filter(Boolean).length : 0;

		return {
			html: container.innerHTML,
			text,
			wordCount,
			excerpt: clip(text, 220)
		};
	} finally {
		dom.window.close();
	}
}
