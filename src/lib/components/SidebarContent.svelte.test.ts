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

function renderSidebar(
	collapsed = false,
	feeds: FeedLink[] = [],
	feedCounts: Record<string, number> = {},
	onCollapse: () => void = () => {}
) {
	return render(SidebarContent, {
		feeds,
		feedCounts,
		counts: { inbox: 24, saved: 9, done: 2, pinned: 5, all: 40 },
		collapsed,
		onCollapse,
		onSave: () => {},
		onAddFeed: () => {},
		onPalette: () => {},
		onHelp: () => {},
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

	it('collapses the expanded sidebar from its header', async () => {
		const onCollapse = vi.fn();
		const { container } = await renderSidebar(false, [], {}, onCollapse);

		const button = container.querySelector<HTMLButtonElement>(
			'button[aria-label="Collapse sidebar"]'
		);
		expect(button).not.toBeNull();
		expect(button!.title).toBe('Collapse sidebar ([)');

		button!.click();
		expect(onCollapse).toHaveBeenCalledOnce();
	});

	it('shows the view counts, and no count for Done and All', async () => {
		const { container } = await renderSidebar();

		const nav = container.querySelector('nav[aria-label="Views"]')!;
		const links = [...nav.querySelectorAll('a')];
		expect(links.map((link) => link.textContent?.replace(/\s+/g, ' ').trim())).toEqual([
			'Inbox 24',
			'Saved 9',
			'Pinned 5',
			'Done',
			'All'
		]);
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

		expect(links.map((link) => link.getAttribute('href'))).toEqual([
			'/',
			'/saved',
			'/pinned',
			'/done',
			'/all'
		]);
		expect(links.map((link) => link.querySelector('span')?.textContent)).toEqual([
			'Inbox',
			'Saved',
			'Pinned',
			'Done',
			'All'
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
			'Pinned',
			'Done',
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

	it('lists feeds in Feeds and newsletters in Newsletters, with counts and the error dot', async () => {
		const { container } = await renderSidebar(
			false,
			[{ ...FEEDS[0], errorCount: 2, lastError: 'HTTP 500' }, FEEDS[1]],
			{ 'feed-1': 6, 'feed-2': 1 }
		);

		const feedSection = [...container.querySelectorAll('section')].find((section) =>
			section.textContent?.includes('Feeds')
		)!;
		const letterSection = [...container.querySelectorAll('section')].find((section) =>
			section.textContent?.includes('Newsletters')
		)!;

		const feedLink = feedSection.querySelector('a[href="/feeds/feed-1"]')!;
		expect(feedLink.textContent).toContain('Example');
		expect(feedLink.textContent).toContain('6');
		const dot = feedLink.querySelector('[data-testid="feed-error"]');
		expect(dot).not.toBeNull();
		expect(dot?.getAttribute('role')).toBe('img');
		expect(dot?.getAttribute('aria-label')).toBe('2 errors');
		expect(dot?.getAttribute('title')).toBe('HTTP 500');
		expect(feedLink.querySelector('svg.lucide-mail')).toBeNull();

		const letterLink = letterSection.querySelector('a[href="/feeds/feed-2"]')!;
		expect(letterLink.textContent).toContain('Letters');
		expect(letterLink.textContent).toContain('1');
		expect(letterLink.querySelector('svg.lucide-mail')).not.toBeNull();

		// The old per-feed overflow menu is gone; only the section's Add feed button remains.
		expect(feedSection.querySelectorAll('button')).toHaveLength(1);
		expect(letterSection.querySelectorAll('button')).toHaveLength(0);
	});
});
