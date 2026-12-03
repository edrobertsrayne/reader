import { chooseCanonicalUrl, normalizeUrl } from '#lib/url.ts';
import { looksLikeFeed } from './feed-detect.ts';
import { findCanonicalLink, findPageTitle } from './html-meta.ts';
import { upsertSavedItem } from './items.ts';
import { enqueueExtraction } from './jobs/extract.ts';
import { PDF_UNSUPPORTED, isPdfContentType, isPdfUrl } from './pdf-detect.ts';
import {
	FetchTimeoutError,
	FetchUnreachableError,
	UrlBlockedError,
	fetchPage
} from './safe-fetch.ts';

const PROBE_TIMEOUT_MS = 2_500;
const PROBE_HEAD_BYTES = 64 * 1024;

export class SaveError extends Error {
	status = 400;
}

export type SaveOutcome = {
	itemId: string;
	created: boolean;
	/** Best title known at save time: the stored one, or the page's `<title>` from the probe. */
	title: string | null;
};

function originalUrl(input: string, normalized: string): string {
	const trimmed = input.trim();
	try {
		return new URL(trimmed).href;
	} catch {
		return normalized;
	}
}

/**
 * The save path: validate and normalize, check the page is an article (not a feed) and reachable,
 * apply its canonical URL, upsert the item and enqueue extraction. The probe is bounded so a slow
 * site falls through to the background job instead of blocking the dialog.
 */
export async function saveArticle(userId: string, input: string): Promise<SaveOutcome> {
	let normalized: string;
	try {
		normalized = normalizeUrl(input);
	} catch {
		throw new SaveError('Enter a valid http or https URL.');
	}

	// Refuse PDFs from the URL alone so the fetch is never attempted.
	if (isPdfUrl(normalized)) throw new SaveError(PDF_UNSUPPORTED);

	let canonical: string | null = null;
	let pageTitle: string | null = null;

	try {
		const page = await fetchPage(normalized, {
			timeoutMs: PROBE_TIMEOUT_MS,
			headLimit: PROBE_HEAD_BYTES
		});

		// A PDF origin may answer 403, so the content type decides before the status does.
		if (isPdfContentType(page.contentType)) {
			throw new SaveError(PDF_UNSUPPORTED);
		}
		if (looksLikeFeed(page.contentType, page.body)) {
			throw new SaveError("That's a feed, not an article. Press shift+a to add a feed.");
		}
		if (page.status >= 200 && page.status < 300) {
			canonical = findCanonicalLink(page.body, page.finalUrl.href);
			pageTitle = findPageTitle(page.body);
		}
	} catch (error) {
		if (error instanceof SaveError) throw error;
		if (error instanceof UrlBlockedError) {
			throw new SaveError(
				"That address can't be fetched. Private and local addresses are blocked."
			);
		}
		if (error instanceof FetchTimeoutError) {
			// Slow sites are extracted in the background.
		} else if (error instanceof FetchUnreachableError) {
			throw new SaveError("Couldn't reach that URL. Check it and try again.");
		} else {
			throw error;
		}
	}

	const itemUrl = chooseCanonicalUrl(normalized, canonical);
	const saved = upsertSavedItem(userId, originalUrl(input, normalized), itemUrl, pageTitle);
	enqueueExtraction(saved.item.id);

	return {
		itemId: saved.item.id,
		created: saved.created,
		title: saved.item.title || pageTitle
	};
}
