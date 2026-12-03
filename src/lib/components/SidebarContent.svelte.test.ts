import { describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import SidebarContent from './SidebarContent.svelte';

const mocks = vi.hoisted(() => ({ pathname: '/' }));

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

	it('lists each feed as a plain link, with the email marker and error badge', async () => {
		const { container } = await renderSidebar(false, [{ ...FEEDS[0], errorCount: 2 }, FEEDS[1]]);

		const nav = container.querySelector('nav[aria-label="Feeds"]')!;
		const links = [...nav.querySelectorAll('a')];

		expect(links.map((link) => link.getAttribute('href'))).toEqual([
			'/feeds/feed-1',
			'/feeds/feed-2'
		]);
		expect(links[0].textContent).toContain('Example');
		expect(links[1].textContent).toContain('Letters');
		expect(links[0].querySelector('[data-testid="feed-error"]')?.textContent?.trim()).toBe('!');
		expect(links[0].querySelector('svg.lucide-mail')).toBeNull();
		expect(links[1].querySelector('svg.lucide-mail')).not.toBeNull();

		// The old per-feed overflow menu is gone; the feed row is just the link.
		expect(nav.querySelectorAll('button')).toHaveLength(0);
	});
});
