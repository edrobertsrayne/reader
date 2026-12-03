import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import FeedMenu from './FeedMenu.svelte';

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
});
