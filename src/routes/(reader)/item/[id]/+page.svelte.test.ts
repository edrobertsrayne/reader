import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import ReaderPage from './+page.svelte';
import type { PageProps } from './$types';

const mocks = vi.hoisted(() => ({
	goto: vi.fn(),
	invalidateAll: vi.fn(),
	toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() })
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto, invalidateAll: mocks.invalidateAll }));
vi.mock('$app/state', () => ({
	page: { url: new URL('http://localhost/item/item-1'), state: {} }
}));
vi.mock('svelte-sonner', () => ({ toast: mocks.toast }));

type FetchCall = { url: string; method: string; json: unknown };

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

function installFetch(body: unknown, status = 200): FetchCall[] {
	const calls: FetchCall[] = [];

	fetchMock.mockImplementation((input, init) => {
		const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
		let json: unknown = null;
		if (typeof init?.body === 'string') {
			try {
				json = JSON.parse(init.body) as unknown;
			} catch {
				json = null;
			}
		}
		calls.push({ url, method: init?.method ?? 'GET', json });
		return Promise.resolve(
			new Response(JSON.stringify(body), {
				status,
				headers: { 'content-type': 'application/json' }
			})
		);
	});

	vi.stubGlobal('fetch', fetchMock);
	return calls;
}

const FEED = { id: 'feed-1', kind: 'rss' as const, title: 'Example feed' };

function makeData(feed: PageProps['data']['feed']): PageProps['data'] {
	const now = new Date();

	return {
		feed,
		position: null,
		item: {
			id: 'item-1',
			userId: 'user-1',
			url: 'https://example.com/article',
			normalizedUrl: 'https://example.com/article',
			feedId: feed?.id ?? null,
			guid: null,
			title: 'An article',
			author: 'Ada',
			siteName: 'Example',
			sourceName: feed?.title ?? null,
			sourceFaviconPng: null,
			excerpt: null,
			leadImageUrl: null,
			wordCount: 1200,
			publishedAt: now,
			savedAt: feed ? null : now,
			enteredInboxAt: now,
			state: 'inbox',
			snoozeUntil: null,
			doneReason: null,
			doneAt: null,
			pinned: false,
			readAt: null,
			progress: 0,
			extractStatus: 'pending',
			extractError: null,
			createdAt: now,
			updatedAt: now,
			content: null
		},
		headings: [],
		feeds: [],
		inbox: {
			filter: 'all',
			counts: { all: 0, new: 0, feeds: 0, saved: 0 },
			items: [],
			nextCursor: null
		},
		tryHarder: false,
		settings: {
			userId: 'user-1',
			theme: 'system',
			sidebarOpen: true,
			infoOpen: true,
			timezone: '',
			typography: { font: 'serif', size: 21, width: 'normal', lineHeight: 'normal' },
			inboundToken: null
		}
	};
}

function renderPage(feed: PageProps['data']['feed']) {
	return render(ReaderPage, { data: makeData(feed), params: { id: 'item-1' }, form: null });
}

/** Below 768px the item actions live in the info sheet, which the header button opens. */
async function openInfoSheet(screen: Awaited<ReturnType<typeof renderPage>>) {
	await screen.getByRole('button', { name: 'Toggle info panel' }).click();
}

beforeEach(() => {
	mocks.goto.mockReset();
	mocks.invalidateAll.mockReset();
	mocks.toast.mockReset();
	mocks.toast.error.mockReset();
	fetchMock.mockReset();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('reader info panel unsubscribe', () => {
	it('offers Unsubscribe when the item belongs to a feed', async () => {
		const screen = await renderPage(FEED);
		await openInfoSheet(screen);

		await expect.element(screen.getByRole('button', { name: 'Unsubscribe' })).toBeVisible();
	});

	it('does not offer Unsubscribe for a standalone saved page', async () => {
		const screen = await renderPage(null);
		await openInfoSheet(screen);

		expect(document.querySelector('[data-testid="unsubscribe"]')).toBeNull();
	});

	it('unsubscribes through the shared client and leaves for the inbox', async () => {
		const calls = installFetch({
			ok: true,
			undoToken: 't1',
			title: 'Example feed',
			removed: 0,
			kept: 1
		});
		const screen = await renderPage(FEED);
		await openInfoSheet(screen);

		await screen.getByRole('button', { name: 'Unsubscribe' }).click();

		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]).toEqual({
			url: '/api/feeds/feed-1',
			method: 'POST',
			json: { action: 'unsubscribe' }
		});
		expect(mocks.toast.mock.calls[0][0]).toBe('Unsubscribed from Example feed');
		await vi.waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/'));
		await vi.waitFor(() => expect(mocks.invalidateAll).toHaveBeenCalledTimes(1));
	});

	it('keeps the undo action wired to the underscore token', async () => {
		const calls = installFetch({
			ok: true,
			undoToken: 't1',
			title: 'Example feed',
			removed: 0,
			kept: 1
		});
		const screen = await renderPage(FEED);
		await openInfoSheet(screen);

		await screen.getByRole('button', { name: 'Unsubscribe' }).click();

		await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalled());
		const options = mocks.toast.mock.calls[0][1] as {
			action?: { label: string; onClick: () => void };
		};
		expect(options.action?.label).toBe('Undo');

		options.action?.onClick();

		await vi.waitFor(() =>
			expect(calls.some((call) => call.url === '/api/triage/undo')).toBe(true)
		);
		expect(calls.find((call) => call.url === '/api/triage/undo')?.json).toEqual({ token: 't1' });
	});

	it('shows the error toast and stays on the item when unsubscribing fails', async () => {
		installFetch({ message: 'Feed not found' }, 404);
		const screen = await renderPage(FEED);
		await openInfoSheet(screen);

		await screen.getByRole('button', { name: 'Unsubscribe' }).click();

		await vi.waitFor(() =>
			expect(mocks.toast.error).toHaveBeenCalledWith('Could not unsubscribe from Example feed.')
		);
		expect(mocks.goto).not.toHaveBeenCalled();
	});
});
