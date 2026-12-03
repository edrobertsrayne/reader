import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import FeedMenu from './FeedMenu.svelte';

const mocks = vi.hoisted(() => ({
	goto: vi.fn(),
	invalidateAll: vi.fn(),
	toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() })
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto, invalidateAll: mocks.invalidateAll }));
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

function makeFeed(autoDoneDays: number | null) {
	return {
		id: 'feed-1',
		kind: 'rss' as const,
		title: 'Example feed',
		customTitle: null,
		siteUrl: 'https://example.com',
		url: 'https://example.com/feed.xml',
		errorCount: 0,
		lastError: null,
		autoDoneDays
	};
}

beforeEach(() => {
	mocks.goto.mockReset();
	mocks.invalidateAll.mockReset();
	mocks.toast.mockReset();
	fetchMock.mockReset();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('FeedMenu', () => {
	it.each([
		[7, '7 days'],
		[null, 'Off']
	])('marks the selected auto-done option (%s) with a Lucide check', async (days, label) => {
		const screen = await render(FeedMenu, { feed: makeFeed(days) });

		await screen.getByTestId('feed-menu').click();

		// The menu is open and the selected option is rendered.
		expect(document.body.textContent).toContain(label);

		const menuItems = [...document.querySelectorAll('[role="menuitem"]')];
		const selected = menuItems.find((item) => item.textContent?.includes(label));

		expect(selected).toBeDefined();
		expect(selected!.querySelector('svg.lucide-check')).not.toBeNull();
	});

	it('unsubscribes through the shared client and leaves the feed page', async () => {
		const calls = installFetch({
			ok: true,
			undoToken: 't1',
			title: 'Example feed',
			removed: 0,
			kept: 1
		});
		const screen = await render(FeedMenu, { feed: makeFeed(null) });

		await screen.getByTestId('feed-menu').click();
		await page.getByRole('menuitem', { name: 'Unsubscribe' }).click();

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

	it('shows an error and stays on the page when unsubscribing fails', async () => {
		installFetch({ message: 'Feed not found' }, 404);
		const screen = await render(FeedMenu, { feed: makeFeed(null) });

		await screen.getByTestId('feed-menu').click();
		await page.getByRole('menuitem', { name: 'Unsubscribe' }).click();

		await vi.waitFor(() =>
			expect(mocks.toast.error).toHaveBeenCalledWith('Could not unsubscribe from Example feed.')
		);
		expect(mocks.goto).not.toHaveBeenCalled();
		expect(mocks.invalidateAll).not.toHaveBeenCalled();
	});
});
