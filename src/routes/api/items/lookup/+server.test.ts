import { beforeEach, describe, expect, it, vi } from 'vitest';
import { now } from '#lib/server/clock.ts';
import { db } from '#lib/server/db/index.ts';
import { feed, item, user } from '#lib/server/db/schema.ts';
import { FetchTimeoutError, type FetchedPage } from '#lib/server/safe-fetch.ts';
import { GET } from './+server.ts';

// `requireApiUser` redirects/401s through the request event, which does not exist in a unit test.
// Everything else in the route runs for real against the in-memory database.
const { currentUser } = vi.hoisted(() => ({ currentUser: { id: 'user-1' } }));
vi.mock('#lib/server/session.ts', () => ({ requireApiUser: () => currentUser }));

// Every outbound fetch in this path goes through fetchPage; the network is never touched.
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

const PLAIN_HTML = `<!doctype html><html><head><title>No feed here</title></head><body><p>Hello.</p></body></html>`;

const HTML_WITH_FEED = `<!doctype html><html><head>
	<title>A site</title>
	<link rel="alternate" type="application/rss+xml" title="Site Feed" href="/feed.xml">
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

function lookup(query: string): Response | Promise<Response> {
	return GET({ url: new URL(`http://localhost/api/items/lookup${query}`) } as never);
}

function query(url: string): string {
	return `?url=${encodeURIComponent(url)}`;
}

function createFeed(id: string, url: string, userId = 'user-1'): void {
	const at = now();
	db.insert(feed).values({ id, userId, url, title: 'Example', createdAt: at, updatedAt: at }).run();
}

beforeEach(() => {
	mocks.fetchPage.mockReset();
	db.delete(item).run();
	db.delete(feed).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
	db.insert(user).values({ id: 'user-2', name: 'Other', email: 'other@example.com' }).run();
});

describe('GET /api/items/lookup', () => {
	it('rejects a missing or invalid url', async () => {
		let response = await lookup('');
		expect(response.status).toBe(400);
		expect(await response.json()).toHaveProperty('message');

		response = await lookup(`?url=${encodeURIComponent('ftp://x.com/a')}`);
		expect(response.status).toBe(400);
	});

	it('answers a saved URL without fetching it', async () => {
		const at = now();
		db.insert(item)
			.values({
				id: 'saved',
				userId: 'user-1',
				url: 'https://example.com/saved',
				normalizedUrl: 'https://example.com/saved',
				savedAt: at,
				enteredInboxAt: at,
				createdAt: at,
				updatedAt: at
			})
			.run();

		const response = await lookup(query('https://example.com/saved'));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ saved: true });
		expect(mocks.fetchPage).not.toHaveBeenCalled();
	});

	it('returns the page-only shape when the page has no feed', async () => {
		mocks.fetchPage.mockResolvedValue(page(PLAIN_HTML));

		const response = await lookup(query('https://example.com/article'));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ saved: false, feed: null, isFeed: false });
	});

	it('offers the feed a page advertises', async () => {
		mocks.fetchPage.mockResolvedValue(page(HTML_WITH_FEED));

		const response = await lookup(query('https://example.com/article'));
		expect(await response.json()).toEqual({
			saved: false,
			feed: { url: 'https://example.com/feed.xml', title: 'Site Feed' },
			isFeed: false
		});
	});

	it('offers the feed without a title when the link has none', async () => {
		mocks.fetchPage.mockResolvedValue(
			page(HTML_WITH_FEED.replace(' title="Site Feed"', ''), {
				url: 'https://example.com/feed.xml'
			})
		);

		const response = await lookup(query('https://example.com/feed.xml'));
		expect(await response.json()).toEqual({
			saved: false,
			feed: { url: 'https://example.com/feed.xml', title: null },
			isFeed: false
		});
	});

	it('does not offer an advertised feed the user already subscribes to', async () => {
		createFeed('feed-1', 'https://example.com/feed.xml');
		mocks.fetchPage.mockResolvedValue(page(HTML_WITH_FEED));

		const response = await lookup(query('https://example.com/article'));
		expect(await response.json()).toEqual({ saved: false, feed: null, isFeed: false });
	});

	it('offers a feed URL as a feed, not as a page', async () => {
		mocks.fetchPage.mockResolvedValue(page(RSS, { url: 'https://example.com/feed.xml' }));

		const response = await lookup(query('https://example.com/feed.xml'));
		expect(await response.json()).toEqual({
			saved: false,
			feed: { url: 'https://example.com/feed.xml', title: 'Example Feed' },
			isFeed: true
		});
	});

	it('marks a feed URL the user already subscribes to', async () => {
		createFeed('feed-1', 'https://example.com/feed.xml');
		mocks.fetchPage.mockResolvedValue(page(RSS, { url: 'https://example.com/feed.xml' }));

		const response = await lookup(query('https://example.com/feed.xml'));
		expect(await response.json()).toEqual({ saved: false, feed: null, isFeed: true });
	});

	it('degrades to the page-only shape when detection fails', async () => {
		mocks.fetchPage.mockRejectedValue(new FetchTimeoutError('slow'));

		const response = await lookup(query('https://example.com/article'));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ saved: false, feed: null, isFeed: false });
	});

	it('degrades to the page-only shape when detection returns an HTTP error', async () => {
		mocks.fetchPage.mockResolvedValue(page(PLAIN_HTML, { status: 500 }));

		const response = await lookup(query('https://example.com/article'));
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ saved: false, feed: null, isFeed: false });
	});
});
