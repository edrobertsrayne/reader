import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { item, job, user } from '#lib/server/db/schema.ts';
import type { FetchedPage } from '#lib/server/safe-fetch.ts';
import { SaveError, saveArticle } from './save.ts';

const mocks = vi.hoisted(() => ({ fetchPage: vi.fn() }));

vi.mock('#lib/server/safe-fetch.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('#lib/server/safe-fetch.ts')>()),
	fetchPage: mocks.fetchPage
}));

function page(
	body: string,
	options: { url?: string; status?: number; contentType?: string } = {}
): FetchedPage {
	return {
		finalUrl: new URL(options.url ?? 'https://example.com/article'),
		status: options.status ?? 200,
		contentType: options.contentType ?? 'text/html',
		body,
		etag: null,
		lastModified: null
	};
}

beforeEach(() => {
	db.delete(job).run();
	db.delete(item).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
	mocks.fetchPage.mockReset();
});

describe('saveArticle PDF rejection', () => {
	it('rejects a .pdf URL before fetching it', async () => {
		const error = await saveArticle('user-1', 'https://example.com/paper.PDF?dl=1').catch(
			(caught: unknown) => caught
		);

		expect(error).toBeInstanceOf(SaveError);
		expect((error as SaveError).message).toBe("PDF import isn't supported yet.");
		expect((error as SaveError).status).toBe(400);
		expect(mocks.fetchPage).not.toHaveBeenCalled();
		expect(db.select().from(item).all()).toEqual([]);
		expect(db.select().from(job).all()).toEqual([]);
	});

	it.each([200, 403])('rejects an application/pdf probe answered with %i', async (status) => {
		mocks.fetchPage.mockResolvedValue(
			page('%PDF-1.7', { status, contentType: 'application/pdf; charset=binary' })
		);

		const error = await saveArticle('user-1', 'https://example.com/paper').catch(
			(caught: unknown) => caught
		);

		expect(error).toBeInstanceOf(SaveError);
		expect((error as SaveError).message).toBe("PDF import isn't supported yet.");
		expect(mocks.fetchPage).toHaveBeenCalledTimes(1);
		expect(db.select().from(item).all()).toEqual([]);
		expect(db.select().from(job).all()).toEqual([]);
	});
});

describe('saveArticle regressions', () => {
	it('saves a normal HTML article and enqueues one extraction', async () => {
		mocks.fetchPage.mockResolvedValue(
			page('<!doctype html><html><head><title>A Title</title></head><body>Hello.</body></html>')
		);

		const saved = await saveArticle('user-1', 'https://example.com/article');

		expect(saved.created).toBe(true);
		expect(saved.title).toBe('A Title');
		expect(db.select().from(item).all()).toHaveLength(1);
		const jobs = db.select().from(job).all();
		expect(jobs).toHaveLength(1);
		expect(jobs[0].kind).toBe('extract');
	});

	it('still rejects an RSS body as a feed', async () => {
		mocks.fetchPage.mockResolvedValue(
			page(`<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title></channel></rss>`, {
				contentType: 'application/rss+xml'
			})
		);

		const error = await saveArticle('user-1', 'https://example.com/feed.xml').catch(
			(caught: unknown) => caught
		);

		expect(error).toBeInstanceOf(SaveError);
		expect((error as SaveError).message).toBe(
			"That's a feed, not an article. Press shift+a to add a feed."
		);
		expect(db.select().from(item).all()).toEqual([]);
		expect(db.select().from(job).all()).toEqual([]);
	});

	it('saves the item and enqueues extraction when the probe times out', async () => {
		const { FetchTimeoutError } = await import('#lib/server/safe-fetch.ts');
		mocks.fetchPage.mockRejectedValue(new FetchTimeoutError('The page took too long to respond'));

		const saved = await saveArticle('user-1', 'https://example.com/slow');

		expect(saved.created).toBe(true);
		expect(db.select().from(item).all()).toHaveLength(1);
		expect(db.select().from(job).all()).toHaveLength(1);
	});
});
