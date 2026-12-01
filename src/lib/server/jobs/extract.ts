import { chooseCanonicalUrl } from '#lib/url.ts';
import { extract, ExtractionError } from '../extract.ts';
import { looksLikeFeed } from '../feed-detect.ts';
import { findCanonicalLink } from '../html-meta.ts';
import { applyCanonicalUrl, getItemById, markExtractFailed, updateExtracted } from '../items.ts';
import {
	FetchTimeoutError,
	FetchUnreachableError,
	UrlBlockedError,
	fetchPage
} from '../safe-fetch.ts';
import { PermanentJobError, enqueueJob, registerJob } from './runner.ts';

export const FEED_HINT = 'This looks like a feed. Press shift+a to add a feed.';

export function enqueueExtraction(itemId: string): void {
	enqueueJob('extract', { itemId });
}

function failureMessage(error: Error): string {
	if (error instanceof UrlBlockedError) return 'That address is not allowed.';
	if (error instanceof FetchTimeoutError) return 'The site took too long to respond.';
	if (error instanceof FetchUnreachableError) return 'Could not reach the site.';
	if (error instanceof ExtractionError) return error.message;
	if (error.message.startsWith('HTTP ')) return `The site returned ${error.message}.`;

	return 'Could not extract this article.';
}

export function registerExtractJob(): void {
	registerJob('extract', {
		async run(payload) {
			const itemId = typeof payload.itemId === 'string' ? payload.itemId : '';
			const item = itemId ? getItemById(itemId) : null;
			if (!item) return;

			let page;
			try {
				page = await fetchPage(item.url);
			} catch (error) {
				if (error instanceof UrlBlockedError) throw new PermanentJobError(error.message);
				throw error;
			}

			if (page.status < 200 || page.status >= 300) {
				throw new Error(`HTTP ${page.status}`);
			}

			if (looksLikeFeed(page.contentType, page.body)) {
				throw new PermanentJobError(FEED_HINT);
			}

			let extracted;
			try {
				extracted = extract(page.finalUrl.href, page.body);
			} catch (error) {
				throw error instanceof ExtractionError ? new PermanentJobError(error.message) : error;
			}

			const canonical = chooseCanonicalUrl(
				page.finalUrl.href,
				findCanonicalLink(page.body, page.finalUrl.href)
			);
			const targetId = applyCanonicalUrl(item.userId, item.id, canonical) ?? item.id;
			updateExtracted(targetId, extracted);
		},

		onFinalFailure(payload, error) {
			const itemId = typeof payload.itemId === 'string' ? payload.itemId : '';
			if (itemId) markExtractFailed(itemId, failureMessage(error));
		}
	});
}
