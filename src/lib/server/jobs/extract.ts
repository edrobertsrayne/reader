import { chooseCanonicalUrl } from '#lib/url.ts';
import { extract, ExtractionError } from '../extract.ts';
import { looksLikeFeed } from '../feed-detect.ts';
import { findCanonicalLink } from '../html-meta.ts';
import { PDF_UNSUPPORTED, isPdfContentType } from '../pdf-detect.ts';
import {
	applyCanonicalUrl,
	deleteItemById,
	findItemByNormalizedUrl,
	getItemById,
	getReaderItem,
	markExtractFailed,
	markTryHarderFailed,
	markTryHarderFinished,
	markTryHarderPending,
	rememberFeedEntry,
	updateExtracted
} from '../items.ts';
import {
	PLAYWRIGHT_EXTRACTOR,
	RenderError,
	renderPage,
	tryHarderAvailable
} from '../playwright.ts';
import { contentSize, shouldReplaceContent } from '../quality.ts';
import {
	FetchTimeoutError,
	FetchUnreachableError,
	UrlBlockedError,
	fetchPage
} from '../safe-fetch.ts';
import { PermanentJobError, enqueueJob, registerJob } from './runner.ts';

export const FEED_HINT = 'This looks like a feed. Press shift+a to add a feed.';

export type ExtractionMode = 'readability' | 'playwright';

function modeOf(payload: Record<string, unknown>): ExtractionMode {
	return payload.mode === 'playwright' ? 'playwright' : 'readability';
}

export function enqueueExtraction(itemId: string): void {
	enqueueJob('extract', { itemId, mode: 'readability' });
}

/** Queues the second, browser-rendered extraction strategy for an item. */
export function enqueueTryHarder(itemId: string): void {
	enqueueJob('extract', { itemId, mode: 'playwright' });
}

function failureMessage(error: Error): string {
	if (error instanceof PermanentJobError) return error.message;
	if (error instanceof UrlBlockedError) return 'That address is not allowed.';
	if (error instanceof FetchTimeoutError) return 'The site took too long to respond.';
	if (error instanceof FetchUnreachableError) return 'Could not reach the site.';
	if (error instanceof ExtractionError) return error.message;
	if (error instanceof RenderError) return error.message;
	if (error.message.startsWith('HTTP ')) return `The site returned ${error.message}.`;

	return 'Could not extract this article.';
}

export function registerExtractJob(): void {
	registerJob('extract', {
		async run(payload) {
			const itemId = typeof payload.itemId === 'string' ? payload.itemId : '';
			const item = itemId ? getItemById(itemId) : null;
			if (!item) return;

			const mode = modeOf(payload);
			const existing = getReaderItem(item.userId, item.id);

			let finalUrl: string;
			let html: string;
			let extractor: string | undefined;

			if (mode === 'playwright') {
				if (!(await tryHarderAvailable())) {
					throw new PermanentJobError('The headless browser is not available.');
				}

				markTryHarderPending(item.id);

				try {
					const rendered = await renderPage(item.url);
					finalUrl = rendered.finalUrl;
					html = rendered.html;
				} catch (error) {
					if (error instanceof UrlBlockedError || error instanceof RenderError) {
						throw new PermanentJobError(error.message);
					}
					throw error;
				}

				extractor = PLAYWRIGHT_EXTRACTOR;
			} else {
				let page;
				try {
					page = await fetchPage(item.url);
				} catch (error) {
					if (error instanceof UrlBlockedError) throw new PermanentJobError(error.message);
					throw error;
				}

				// Before the status check: a PDF origin may answer 403, and a PDF is not retryable.
				if (isPdfContentType(page.contentType)) {
					throw new PermanentJobError(PDF_UNSUPPORTED);
				}
				if (page.status < 200 || page.status >= 300) {
					throw new Error(`HTTP ${page.status}`);
				}
				if (looksLikeFeed(page.contentType, page.body)) {
					throw new PermanentJobError(FEED_HINT);
				}

				finalUrl = page.finalUrl.href;
				html = page.body;
			}

			let extracted;
			try {
				extracted = extract(finalUrl, html, extractor);
			} catch (error) {
				throw error instanceof ExtractionError ? new PermanentJobError(error.message) : error;
			}

			const declaredCanonical = findCanonicalLink(html, finalUrl);
			let targetId = item.id;

			if (declaredCanonical) {
				const canonical = chooseCanonicalUrl(finalUrl, declaredCanonical);

				if (item.feedId) {
					const target = findItemByNormalizedUrl(item.userId, canonical);
					// The entry is a duplicate of an item the owner already has. Leave that item
					// alone (it may be done) and remember the entry so later polls skip it.
					rememberFeedEntry(item.feedId, item.guid, item.normalizedUrl);
					if (target && target.id !== item.id) {
						deleteItemById(item.id);
						return;
					}
				}

				targetId = applyCanonicalUrl(item.userId, item.id, canonical) ?? item.id;
			}

			if (mode === 'playwright' && existing?.content) {
				const replace = shouldReplaceContent(
					contentSize(existing.content.text),
					contentSize(extracted.text)
				);
				if (!replace) {
					markTryHarderFinished(targetId);
					return;
				}
			}

			updateExtracted(targetId, extracted);
		},

		onFinalFailure(payload, error) {
			const itemId = typeof payload.itemId === 'string' ? payload.itemId : '';
			const item = itemId ? getItemById(itemId) : null;
			if (!item) return;

			const message = failureMessage(error);
			if (modeOf(payload) === 'playwright') {
				const existing = getReaderItem(item.userId, item.id);
				if (existing?.content) {
					markTryHarderFailed(item.id, message);
					return;
				}
			}

			markExtractFailed(item.id, message);
		}
	});
}
