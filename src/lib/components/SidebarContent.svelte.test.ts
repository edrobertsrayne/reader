import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { page as browserPage, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import SidebarContent from './SidebarContent.svelte';

const mocks = vi.hoisted(() => ({
	goto: vi.fn(),
	invalidateAll: vi.fn(),
	toast: Object.assign(vi.fn(), { error: vi.fn(), dismiss: vi.fn() }),
	pathname: '/'
}));

vi.mock('$app/navigation', () => ({ goto: mocks.goto, invalidateAll: mocks.invalidateAll }));
vi.mock('svelte-sonner', () => ({ toast: mocks.toast }));
vi.mock('$app/state', () => ({
	page: {
		get url() {
			return new URL(`http://localhost${mocks.pathname}`);
		}
	}
}));

type FeedLink = {
	id: string;
	kind: 'rss' | 'email';
	title: string;
	errorCount: number;
	lastError: string | null;
	faviconUrl: string | null;
};

const FEEDS: FeedLink[] = [
	{
		id: 'feed-1',
		kind: 'rss',
		title: 'Example',
		errorCount: 0,
		lastError: null,
		faviconUrl: null
	},
	{
		id: 'feed-2',
		kind: 'email',
		title: 'Letters',
		errorCount: 0,
		lastError: null,
		faviconUrl: null
	}
];

function renderSidebar(collapsed = false, feeds: FeedLink[] = [], onNavigate = vi.fn()) {
	return render(SidebarContent, {
		feeds,
		collapsed,
		onCollapse: () => {},
		onNavigate,
		onSave: () => {},
		onAddFeed: () => {},
		onSignOut: () => {}
	});
}

const EMAIL = 'owner@example.com';

type FetchCall = { url: string; method: string; json: unknown };

const fetchMock = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>();

function jsonResponse(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

function installFetch(response: Response | (() => Response | Promise<Response>)): FetchCall[] {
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
		return Promise.resolve(typeof response === 'function' ? response() : response);
	});

	vi.stubGlobal('fetch', fetchMock);
	return calls;
}

function feedTrigger(container: HTMLElement, title: string): HTMLButtonElement {
	return container.querySelector(
		`button[data-testid="sidebar-feed-menu"][aria-label="Feed options for ${title}"]`
	) as HTMLButtonElement;
}

beforeEach(() => {
	mocks.goto.mockReset();
	mocks.invalidateAll.mockReset();
	mocks.toast.mockReset();
	mocks.toast.error.mockReset();
	mocks.toast.dismiss.mockReset();
	mocks.pathname = '/';
	fetchMock.mockReset();
});

afterEach(() => {
	vi.unstubAllGlobals();
});

describe('SidebarContent', () => {
	it('shows the capitalised app name in the expanded sidebar', async () => {
		const { container } = await renderSidebar();

		const wordmarks = [...container.querySelectorAll('span')].filter(
			(span) => span.textContent === 'Reader'
		);
		expect(wordmarks).toHaveLength(1);
		expect(wordmarks[0].className).toContain('font-semibold');
		expect(wordmarks[0].className).toContain('tracking-tight');

		const lowercase = [...container.querySelectorAll('span')].filter(
			(span) => span.textContent === 'reader'
		);
		expect(lowercase).toHaveLength(0);
	});

	it('shows no keyboard shortcut hints in the expanded views nav', async () => {
		const { container } = await renderSidebar();

		const nav = container.querySelector('nav[aria-label="Views"]');
		expect(nav).not.toBeNull();
		expect(nav!.querySelectorAll('kbd')).toHaveLength(0);

		const text = nav!.textContent ?? '';
		for (const hint of ['g i', 'g s', 'g d', 'g p', 'g a']) {
			expect(text).not.toContain(hint);
		}
	});

	it('keeps the views links in the expanded sidebar', async () => {
		const { container } = await renderSidebar();

		const nav = container.querySelector('nav[aria-label="Views"]')!;
		const links = [...nav.querySelectorAll('a')];

		expect(links.map((link) => link.textContent?.trim())).toEqual([
			'Inbox',
			'Saved',
			'Done',
			'Pinned',
			'All'
		]);
		expect(links.map((link) => link.getAttribute('href'))).toEqual([
			'/',
			'/saved',
			'/done',
			'/pinned',
			'/all'
		]);
	});

	it('shows no keyboard shortcut hints and keeps the links in the collapsed sidebar', async () => {
		const { container } = await renderSidebar(true);

		const nav = container.querySelector('nav[aria-label="Views"]')!;

		expect(nav.querySelectorAll('kbd')).toHaveLength(0);
		const links = [...nav.querySelectorAll('a')];
		expect(links).toHaveLength(5);
		expect(links.map((link) => link.getAttribute('title'))).toEqual([
			'Inbox',
			'Saved',
			'Done',
			'Pinned',
			'All'
		]);
	});

	it('does not show the user email in the expanded sidebar', async () => {
		const { container } = await renderSidebar();

		expect(container.textContent).not.toContain(EMAIL);
		expect(container.querySelector(`[title="${EMAIL}"]`)).toBeNull();
	});

	it('does not show the user email in the collapsed sidebar', async () => {
		const { container } = await renderSidebar(true);

		expect(container.textContent).not.toContain(EMAIL);
		expect(container.querySelector(`[title="${EMAIL}"]`)).toBeNull();
	});

	it('keeps Settings and Sign out in the footer', async () => {
		for (const collapsed of [false, true]) {
			const { container } = await renderSidebar(collapsed);

			const settings = container.querySelector('a[href="/settings"]');
			expect(settings, `Settings link in collapsed=${collapsed}`).not.toBeNull();

			const signOut = container.querySelector('button[aria-label="Sign out"]');
			expect(signOut, `Sign out button in collapsed=${collapsed}`).not.toBeNull();
		}
	});

	it('renders one options trigger per feed, labelled with the feed title', async () => {
		const { container } = await renderSidebar(false, FEEDS);

		const nav = container.querySelector('nav[aria-label="Feeds"]')!;
		const triggers = [...nav.querySelectorAll('button[data-testid="sidebar-feed-menu"]')];

		expect(triggers).toHaveLength(FEEDS.length);
		expect(triggers.map((trigger) => trigger.getAttribute('aria-label'))).toEqual([
			'Feed options for Example',
			'Feed options for Letters'
		]);
	});

	it('never nests a button inside a feed link', async () => {
		const { container } = await renderSidebar(false, FEEDS);

		const nav = container.querySelector('nav[aria-label="Feeds"]')!;
		expect(nav.querySelectorAll('a button')).toHaveLength(0);
	});

	it('opens a menu with a single danger-coloured Unsubscribe item', async () => {
		const screen = await renderSidebar(false, FEEDS);

		await screen.getByRole('button', { name: 'Feed options for Example' }).click();

		const items = [...document.querySelectorAll('[role="menuitem"]')];
		expect(items).toHaveLength(1);
		expect(items[0].textContent?.trim()).toBe('Unsubscribe');
		expect(items[0].className).toContain('text-danger');
	});

	it('renders no options triggers in the collapsed sidebar', async () => {
		const { container } = await renderSidebar(true, FEEDS);

		expect(container.querySelectorAll('[data-testid="sidebar-feed-menu"]')).toHaveLength(0);
	});

	it('unsubscribes from a feed that is not open and refreshes the sidebar', async () => {
		const onNavigate = vi.fn();
		const calls = installFetch(
			jsonResponse({ ok: true, undoToken: 't1', title: 'Example', removed: 0, kept: 1 })
		);
		const { container } = await renderSidebar(false, FEEDS, onNavigate);

		feedTrigger(container, 'Example').click();
		await browserPage.getByRole('menuitem', { name: 'Unsubscribe' }).click();

		await vi.waitFor(() => expect(calls).toHaveLength(1));
		expect(calls[0]).toEqual({
			url: '/api/feeds/feed-1',
			method: 'POST',
			json: { action: 'unsubscribe' }
		});
		expect(mocks.toast).toHaveBeenCalled();
		expect(mocks.toast.mock.calls[0][0]).toBe('Unsubscribed from Example');
		await vi.waitFor(() => expect(mocks.invalidateAll).toHaveBeenCalledTimes(1));
		expect(mocks.goto).not.toHaveBeenCalled();
		expect(onNavigate).not.toHaveBeenCalled();
	});

	it('ties the undo action to the server undo token', async () => {
		const calls = installFetch(
			jsonResponse({ ok: true, undoToken: 't1', title: 'Example', removed: 0, kept: 1 })
		);
		const { container } = await renderSidebar(false, FEEDS);

		feedTrigger(container, 'Example').click();
		await browserPage.getByRole('menuitem', { name: 'Unsubscribe' }).click();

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

	it('mentions the blocked sender when unsubscribing from an email feed', async () => {
		installFetch(
			jsonResponse({ ok: true, undoToken: 't2', title: 'Letters', removed: 0, kept: 1 })
		);
		const { container } = await renderSidebar(false, FEEDS);

		feedTrigger(container, 'Letters').click();
		await browserPage.getByRole('menuitem', { name: 'Unsubscribe' }).click();

		await vi.waitFor(() => expect(mocks.toast).toHaveBeenCalled());
		expect(mocks.toast.mock.calls[0][0]).toBe(
			'Unsubscribed from Letters. Future email from this sender will be dropped.'
		);
	});

	it('navigates to the inbox when the open feed is unsubscribed', async () => {
		mocks.pathname = '/feeds/feed-1';
		const onNavigate = vi.fn();
		installFetch(
			jsonResponse({ ok: true, undoToken: 't1', title: 'Example', removed: 0, kept: 1 })
		);
		const { container } = await renderSidebar(false, FEEDS, onNavigate);

		feedTrigger(container, 'Example').click();
		await browserPage.getByRole('menuitem', { name: 'Unsubscribe' }).click();

		await vi.waitFor(() => expect(mocks.goto).toHaveBeenCalledWith('/'));
		expect(onNavigate).toHaveBeenCalledTimes(1);
		await vi.waitFor(() => expect(mocks.invalidateAll).toHaveBeenCalledTimes(1));
		expect(mocks.goto.mock.invocationCallOrder[0]).toBeLessThan(
			mocks.invalidateAll.mock.invocationCallOrder[0]
		);
	});

	it('shows an error and stays put when the request fails', async () => {
		const onNavigate = vi.fn();
		installFetch(jsonResponse({ message: 'Feed not found' }, 404));
		const { container } = await renderSidebar(false, FEEDS, onNavigate);

		feedTrigger(container, 'Example').click();
		await browserPage.getByRole('menuitem', { name: 'Unsubscribe' }).click();

		await vi.waitFor(() =>
			expect(mocks.toast.error).toHaveBeenCalledWith('Could not unsubscribe from Example.')
		);
		expect(mocks.goto).not.toHaveBeenCalled();
		expect(mocks.invalidateAll).not.toHaveBeenCalled();
		expect(onNavigate).not.toHaveBeenCalled();
	});

	it('reaches the options trigger with Tab and opens it with Enter', async () => {
		const { container } = await renderSidebar(false, FEEDS);

		const link = container.querySelector('nav[aria-label="Feeds"] a') as HTMLElement;
		link.focus();
		expect(document.activeElement).toBe(link);

		await userEvent.tab();
		expect(document.activeElement).toBe(feedTrigger(container, 'Example'));

		await userEvent.keyboard('{Enter}');
		expect(document.querySelectorAll('[role="menuitem"]')).toHaveLength(1);
	});
});
