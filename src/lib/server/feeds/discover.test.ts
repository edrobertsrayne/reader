import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
	FetchTimeoutError,
	FetchUnreachableError,
	UrlBlockedError,
	type FetchedPage
} from '../safe-fetch.ts';
import { CLIPBOARD_DETECT_TIMEOUT_MS, detectFeed, discoverFeeds } from './discover.ts';
import { FeedError } from './errors.ts';

const mocks = vi.hoisted(() => ({ fetchPage: vi.fn() }));

vi.mock('#lib/server/safe-fetch.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/safe-fetch.ts')>()),
	fetchPage: mocks.fetchPage
}));

const RSS = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0">
	<channel>
		<title>Example Feed</title>
		<link>https://example.com/</link>
		<description>An example.</description>
		<item><title>One</title><link>https://example.com/one</link><guid>one</guid></item>
	</channel>
</rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
	<title>Atom Feed</title>
	<id>https://example.com/</id>
	<updated>2026-01-01T00:00:00Z</updated>
	<entry>
		<title>One</title>
		<id>https://example.com/one</id>
		<updated>2026-01-01T00:00:00Z</updated>
		<link href="https://example.com/one"/>
	</entry>
</feed>`;

const PLAIN_HTML = `<!doctype html><html><head><title>No feed here</title></head><body><p>Hello.</p></body></html>`;

const HTML_TWO_FEEDS = `<!doctype html><html><head>
	<title>A site</title>
	<link rel="alternate" type="application/rss+xml" title="First Feed" href="/first.xml">
	<link rel="alternate" type="application/atom+xml" title="Second Feed" href="https://cdn.example.com/second.xml">
</head><body><p>Hello.</p></body></html>`;

function page(body: string, options: { url?: string; status?: number } = {}): FetchedPage {
	return {
		finalUrl: new URL(options.url ?? 'https://example.com/article'),
		status: options.status ?? 200,
		contentType: 'text/html',
		body,
		etag: null,
		lastModified: null,
		headers: new Headers({ 'content-type': 'text/html' })
	};
}

beforeEach(() => {
	mocks.fetchPage.mockReset();
});

describe('detectFeed', () => {
	it('detects an RSS document as the feed itself', async () => {
		mocks.fetchPage.mockResolvedValue(page(RSS, { url: 'https://example.com/feed.xml' }));

		await expect(detectFeed('https://example.com/feed.xml')).resolves.toEqual({
			kind: 'self',
			url: 'https://example.com/feed.xml',
			title: 'Example Feed'
		});
	});

	it('detects an Atom document as the feed itself', async () => {
		mocks.fetchPage.mockResolvedValue(page(ATOM, { url: 'https://example.com/atom.xml' }));

		await expect(detectFeed('https://example.com/atom.xml')).resolves.toEqual({
			kind: 'self',
			url: 'https://example.com/atom.xml',
			title: 'Atom Feed'
		});
	});

	it('offers the first advertised feed and resolves its relative href', async () => {
		mocks.fetchPage.mockResolvedValue(page(HTML_TWO_FEEDS));

		await expect(detectFeed('https://example.com/post')).resolves.toEqual({
			kind: 'advertised',
			url: 'https://example.com/first.xml',
			title: 'First Feed'
		});
	});

	it('returns null for HTML with no feed links using exactly one fetch', async () => {
		mocks.fetchPage.mockResolvedValue(page(PLAIN_HTML));

		await expect(detectFeed('https://example.com/post')).resolves.toBeNull();
		expect(mocks.fetchPage).toHaveBeenCalledTimes(1);
	});

	it.each([
		['a timeout', new FetchTimeoutError('slow')],
		['a blocked address', new UrlBlockedError('private')],
		['an unreachable host', new FetchUnreachableError('dns')],
		['a generic error', new Error('boom')]
	])('returns null without throwing on %s', async (_label, error) => {
		mocks.fetchPage.mockRejectedValue(error);

		await expect(detectFeed('https://example.com/post')).resolves.toBeNull();
		expect(mocks.fetchPage).toHaveBeenCalledTimes(1);
	});

	it.each([404, 500])('returns null for an HTTP %i response', async (status) => {
		mocks.fetchPage.mockResolvedValue(page(PLAIN_HTML, { status }));

		await expect(detectFeed('https://example.com/post')).resolves.toBeNull();
	});

	it('uses the 4 second clipboard timeout by default', async () => {
		mocks.fetchPage.mockResolvedValue(page(PLAIN_HTML));

		await detectFeed('https://example.com/post');

		expect(CLIPBOARD_DETECT_TIMEOUT_MS).toBe(4_000);
		expect(mocks.fetchPage).toHaveBeenCalledWith('https://example.com/post', { timeoutMs: 4_000 });
	});

	it('honours an explicit timeout', async () => {
		mocks.fetchPage.mockResolvedValue(page(PLAIN_HTML));

		await detectFeed('https://example.com/post', { timeoutMs: 1_500 });

		expect(mocks.fetchPage).toHaveBeenCalledWith('https://example.com/post', { timeoutMs: 1_500 });
	});
});

describe('discoverFeeds', () => {
	it('returns a direct feed as itself', async () => {
		mocks.fetchPage.mockResolvedValue(page(RSS, { url: 'https://example.com/feed.xml' }));

		await expect(discoverFeeds('https://example.com/feed.xml')).resolves.toEqual([
			{ url: 'https://example.com/feed.xml', title: 'Example Feed' }
		]);
	});

	it('returns every advertised feed', async () => {
		mocks.fetchPage.mockResolvedValue(page(HTML_TWO_FEEDS));

		await expect(discoverFeeds('https://example.com/post')).resolves.toEqual([
			{ url: 'https://example.com/first.xml', title: 'First Feed' },
			{ url: 'https://cdn.example.com/second.xml', title: 'Second Feed' }
		]);
	});

	it('falls back to probing common paths', async () => {
		mocks.fetchPage
			.mockResolvedValueOnce(page(PLAIN_HTML))
			.mockResolvedValueOnce(page(RSS, { url: 'https://example.com/feed' }));

		await expect(discoverFeeds('https://example.com/post')).resolves.toEqual([
			{ url: 'https://example.com/feed', title: 'Example Feed' }
		]);
		expect(mocks.fetchPage).toHaveBeenCalledTimes(2);
		expect(mocks.fetchPage).toHaveBeenLastCalledWith('https://example.com/feed', {
			timeoutMs: 8_000
		});
	});

	it('throws the familiar error when every probe fails', async () => {
		mocks.fetchPage.mockResolvedValue(page(PLAIN_HTML));

		await expect(discoverFeeds('https://example.com/post')).rejects.toThrow(FeedError);
		await expect(discoverFeeds('https://example.com/post')).rejects.toThrow(
			'Could not find a feed at that address.'
		);
	});

	it('maps a blocked address to the readable FeedError', async () => {
		mocks.fetchPage.mockRejectedValue(new UrlBlockedError('private'));

		await expect(discoverFeeds('https://example.com/post')).rejects.toThrow(
			"That address can't be fetched. Private and local addresses are blocked."
		);
	});
});
