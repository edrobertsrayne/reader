import { isPdfExtractor } from '#lib/extractors.ts';
import { chooseCanonicalUrl } from '#lib/url.ts';
import { BOT_CHALLENGE_MESSAGE, isBotChallenge } from '../bot-check.ts';
import { extract, extractPdf, ExtractionError, type ExtractedArticle } from '../extract.ts';
import { looksLikeFeed } from '../feed-detect.ts';
import { findCanonicalLink } from '../html-meta.ts';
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
import { looksLikePdf } from '../pdf.ts';
import { contentSize, shouldReplaceContent } from '../quality.ts';
import {
	FetchTimeoutError,
	FetchUnreachableError,
	UrlBlockedError,
	fetchDocument
} from '../safe-fetch.ts';
import { PermanentJobError, enqueueJob, registerJob } from './runner.ts';

export const FEED_HINT = 'This looks like a feed. Press shift+a to add a feed.';
export const PDF_TRY_HARDER_HINT = 'Try harder does not apply to PDFs.';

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

function extractOrFail(run: () => ExtractedArticle): ExtractedArticle {
	try {
		return run();
	} catch (error) {
		throw error instanceof ExtractionError ? new PermanentJobError(error.message) : error;
	}
}

async function extractOrFailAsync(run: () => Promise<ExtractedArticle>): Promise<ExtractedArticle> {
	try {
		return await run();
	} catch (error) {
		throw error instanceof ExtractionError ? new PermanentJobError(error.message) : error;
	}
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
			let html: string | null = null;
			let extracted;

			if (mode === 'playwright') {
				if (isPdfExtractor(existing?.content?.extractor)) {
					throw new PermanentJobError(PDF_TRY_HARDER_HINT);
				}
				if (!(await tryHarderAvailable())) {
					throw new PermanentJobError('The headless browser is not available.');
				}

				markTryHarderPending(item.id);

				let rendered: { html: string; finalUrl: string };
				try {
					rendered = await renderPage(item.url);
				} catch (error) {
					if (error instanceof UrlBlockedError || error instanceof RenderError) {
						throw new PermanentJobError(error.message);
					}
					throw error;
				}

				finalUrl = rendered.finalUrl;
				html = rendered.html;
				extracted = extractOrFail(() =>
					extract(rendered.finalUrl, rendered.html, PLAYWRIGHT_EXTRACTOR)
				);
			} else {
				let document;
				try {
					document = await fetchDocument(item.url);
				} catch (error) {
					if (error instanceof UrlBlockedError) throw new PermanentJobError(error.message);
					throw error;
				}

				// Read only the start of the body for the checks; a PDF can be megabytes of binary.
				const head = document.bytes.subarray(0, 64 * 1024).toString('utf8');
				if (isBotChallenge(document.status, document.headers, head)) {
					throw new PermanentJobError(BOT_CHALLENGE_MESSAGE);
				}
				if (document.status < 200 || document.status >= 300) {
					throw new Error(`HTTP ${document.status}`);
				}

				finalUrl = document.finalUrl.href;

				if (looksLikePdf(document.contentType, document.bytes)) {
					extracted = await extractOrFailAsync(() => extractPdf(finalUrl, document.bytes));
				} else {
					const body = document.bytes.toString('utf8');
					if (looksLikeFeed(document.contentType, body)) {
						throw new PermanentJobError(FEED_HINT);
					}
					html = body;
					extracted = extractOrFail(() => extract(finalUrl, body));
				}
			}

			// PDFs declare no canonical link, so they keep the URL they were saved with.
			const declaredCanonical = html === null ? null : findCanonicalLink(html, finalUrl);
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
