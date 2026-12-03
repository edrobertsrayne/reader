import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { item, itemContent, job, user } from '#lib/server/db/schema.ts';
import { now, resetClock } from '../clock.ts';
import type { FetchedPage } from '../safe-fetch.ts';
import { enqueueExtraction, registerExtractJob } from './extract.ts';
import { runDueJobs } from './runner.ts';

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
		finalUrl: new URL(options.url ?? 'https://example.com/paper'),
		status: options.status ?? 200,
		contentType: options.contentType ?? 'text/html',
		body,
		etag: null,
		lastModified: null
	};
}

const FILLER = `
<p>The quiet web is not a place so much as a pace. It is the difference between a page that wants your attention and a page that merely has something to say.</p>
<p>A good reading view removes the scaffolding of the site around the words: the navigation, the newsletter prompts, the cookie banners.</p>
<p>We built this fixture to exercise that path end to end. It is deliberately ordinary and needs no browser extension.</p>
<p>The measure of success is simple: the words survive, the scripts do not, and the shape of the page stays calm.</p>`;

const ARTICLE_HTML = `<!doctype html><html><head><title>A Long Read</title></head><body><article><h1>A Long Read</h1>${FILLER}<h2>One</h2>${FILLER}</article></body></html>`;

function seedItem(url: string): void {
	const at = now();
	db.insert(item)
		.values({
			id: 'item-1',
			userId: 'user-1',
			url,
			normalizedUrl: url,
			enteredInboxAt: at,
			state: 'inbox',
			extractStatus: 'pending',
			createdAt: at,
			updatedAt: at
		})
		.run();
}

beforeEach(() => {
	resetClock();
	db.delete(job).run();
	db.delete(itemContent).run();
	db.delete(item).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
	mocks.fetchPage.mockReset();
	registerExtractJob();
});

afterEach(() => {
	resetClock();
});

describe('extract job PDF guard', () => {
	it('fails a PDF extraction permanently with the PDF message after one run', async () => {
		seedItem('https://example.com/paper');
		mocks.fetchPage.mockResolvedValue(
			page('%PDF-1.7', { status: 403, contentType: 'application/pdf' })
		);

		enqueueExtraction('item-1');
		await runDueJobs();

		const row = db.select().from(item).where(eq(item.id, 'item-1')).get();
		expect(row?.extractStatus).toBe('failed');
		expect(row?.extractError).toBe("PDF import isn't supported yet.");
		expect(db.select().from(itemContent).where(eq(itemContent.itemId, 'item-1')).get()).toBe(
			undefined
		);

		const jobs = db.select().from(job).all();
		expect(jobs).toHaveLength(1);
		expect(jobs[0].status).toBe('failed');
		expect(mocks.fetchPage).toHaveBeenCalledTimes(1);
	});

	it('still extracts a normal HTML page', async () => {
		seedItem('https://example.com/article');
		mocks.fetchPage.mockResolvedValue(page(ARTICLE_HTML, { url: 'https://example.com/article' }));

		enqueueExtraction('item-1');
		await runDueJobs();

		const row = db.select().from(item).where(eq(item.id, 'item-1')).get();
		expect(row?.extractStatus).toBe('ok');
		expect(row?.extractError).toBeNull();
		expect(
			db.select().from(itemContent).where(eq(itemContent.itemId, 'item-1')).get()
		).toBeDefined();

		const jobs = db.select().from(job).all();
		expect(jobs).toHaveLength(1);
		expect(jobs[0].status).toBe('done');
	});
});
