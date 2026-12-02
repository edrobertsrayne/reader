import { normalizeUrl } from '#lib/url.ts';
import { findFeedLinks } from '../html-meta.ts';
import {
	FetchTimeoutError,
	FetchUnreachableError,
	UrlBlockedError,
	fetchPage,
	type FetchedPage
} from '../safe-fetch.ts';
import { FeedError } from './errors.ts';
import { mapFeed, parseFeedDocument } from './parse.ts';

const COMMON_PATHS = ['/feed', '/rss', '/atom.xml', '/feed.xml', '/index.xml'];
const PROBE_TIMEOUT_MS = 8_000;

export type FeedChoice = { url: string; title: string | null };

function feedChoice(text: string, url: string): FeedChoice | null {
	const parsed = parseFeedDocument(text, 0);
	if (!parsed) return null;
	const mapped = mapFeed(parsed, url);
	return { url, title: mapped.title || null };
}

function errorMessage(error: unknown): never {
	if (error instanceof FeedError) throw error;
	if (error instanceof UrlBlockedError) {
		throw new FeedError("That address can't be fetched. Private and local addresses are blocked.");
	}
	if (error instanceof FetchTimeoutError) {
		throw new FeedError('That site took too long to respond.');
	}
	if (error instanceof FetchUnreachableError) {
		throw new FeedError("Couldn't reach that URL. Check it and try again.");
	}
	throw error;
}

/**
 * Turns a feed URL or a site URL into feed candidates. A feed URL answers with itself; an HTML page
 * answers with its `<link rel="alternate">` feeds; otherwise common paths are probed.
 */
export async function discoverFeeds(input: string): Promise<FeedChoice[]> {
	let normalized: string;
	try {
		normalized = normalizeUrl(input);
	} catch {
		throw new FeedError('Enter a valid http or https URL.');
	}

	let page: FetchedPage;
	try {
		page = await fetchPage(normalized);
	} catch (error) {
		errorMessage(error);
	}

	if (page.status >= 400) {
		throw new FeedError(`That site returned HTTP ${page.status}.`);
	}

	const direct = feedChoice(page.body, normalizeUrl(page.finalUrl.href));
	if (direct) return [direct];

	const advertised = findFeedLinks(page.body, page.finalUrl.href);
	if (advertised.length > 0) {
		return advertised.map((link) => ({ url: link.url, title: link.title }));
	}

	for (const path of COMMON_PATHS) {
		const candidate = new URL(path, page.finalUrl.origin).href;
		try {
			const probe = await fetchPage(candidate, { timeoutMs: PROBE_TIMEOUT_MS });
			if (probe.status < 300) {
				const found = feedChoice(probe.body, normalizeUrl(probe.finalUrl.href));
				if (found) return [found];
			}
		} catch {
			// The next common path may still exist.
		}
	}

	throw new FeedError('Could not find a feed at that address.');
}
