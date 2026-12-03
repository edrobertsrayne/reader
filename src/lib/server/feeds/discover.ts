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

/** How long the clipboard lookup may spend looking for a feed before it gives up silently. */
export const CLIPBOARD_DETECT_TIMEOUT_MS = 4_000;

export type FeedChoice = { url: string; title: string | null };

/** A feed found by `detectFeed`; `self` means the fetched URL is the feed document. */
export type DetectedFeed = { kind: 'self' | 'advertised'; url: string; title: string | null };

function feedChoice(text: string, url: string): FeedChoice | null {
	const parsed = parseFeedDocument(text, 0);
	if (!parsed) return null;
	const mapped = mapFeed(parsed, url);
	return { url, title: mapped.title || null };
}

/**
 * The feeds a fetched page carries: itself when the body parses as a feed, otherwise the feeds it
 * advertises. Shared by `discoverFeeds` and `detectFeed` so both parse identically.
 */
function feedsInPage(page: FetchedPage): { isFeed: boolean; feeds: FeedChoice[] } {
	const direct = feedChoice(page.body, normalizeUrl(page.finalUrl.href));
	if (direct) return { isFeed: true, feeds: [direct] };

	const advertised = findFeedLinks(page.body, page.finalUrl.href).map((link) => ({
		url: link.url,
		title: link.title
	}));
	return { isFeed: false, feeds: advertised };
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

	const found = feedsInPage(page);
	if (found.feeds.length > 0) return found.feeds;

	for (const path of COMMON_PATHS) {
		const candidate = new URL(path, page.finalUrl.origin).href;
		try {
			const probe = await fetchPage(candidate, { timeoutMs: PROBE_TIMEOUT_MS });
			if (probe.status < 300) {
				const probed = feedChoice(probe.body, normalizeUrl(probe.finalUrl.href));
				if (probed) return [probed];
			}
		} catch {
			// The next common path may still exist.
		}
	}

	throw new FeedError('Could not find a feed at that address.');
}

/**
 * Cheap feed detection for the clipboard prompt: one safe fetch of the URL, no common-path
 * probing. Returns null for every failure so the prompt silently falls back to saving the page.
 */
export async function detectFeed(
	input: string,
	options: { timeoutMs?: number } = {}
): Promise<DetectedFeed | null> {
	let normalized: string;
	try {
		normalized = normalizeUrl(input);
	} catch {
		return null;
	}

	let page: FetchedPage;
	try {
		page = await fetchPage(normalized, {
			timeoutMs: options.timeoutMs ?? CLIPBOARD_DETECT_TIMEOUT_MS
		});
	} catch {
		return null;
	}

	if (page.status >= 400) return null;

	const found = feedsInPage(page);
	const first = found.feeds[0];
	if (!first) return null;

	return { kind: found.isFeed ? 'self' : 'advertised', url: first.url, title: first.title };
}
