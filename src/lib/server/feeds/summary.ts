import { JSDOM } from 'jsdom';
import { clip, sanitizeArticleHtml } from '../extract.ts';

export type PreparedSummary = {
	html: string;
	text: string;
	wordCount: number;
	excerpt: string;
};

/**
 * Feed content is third-party HTML. It goes through the same sanitizer as article extraction and
 * is made absolute against the feed/site URL; this only adds the text and excerpt the inbox needs.
 */
export function prepareSummary(html: string, baseUrl: string): PreparedSummary {
	if (!html.trim()) return { html: '', text: '', wordCount: 0, excerpt: '' };

	const dom = new JSDOM(`<!doctype html><body><div id="feed-root">${html}</div></body>`, {
		url: baseUrl
	});
	const { document } = dom.window;

	try {
		const root = document.getElementById('feed-root');
		if (!root) return { html: '', text: '', wordCount: 0, excerpt: '' };

		const clean = sanitizeArticleHtml(root.innerHTML, document, baseUrl);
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
