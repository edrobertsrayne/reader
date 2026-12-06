import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import FeedMenu from './FeedMenu.svelte';

const mocks = vi.hoisted(() => ({ invalidateAll: vi.fn(), showUndoToast: vi.fn() }));

vi.mock('$app/navigation', () => ({ invalidateAll: mocks.invalidateAll }));
vi.mock('#lib/triage-client.ts', () => ({ showUndoToast: mocks.showUndoToast }));

function makeFeed() {
	return {
		id: 'feed-1',
		kind: 'rss' as const,
		title: 'Example feed',
		customTitle: null,
		siteUrl: 'https://example.com',
		url: 'https://example.com/feed.xml',
		errorCount: 0,
		lastError: null
	};
}

afterEach(() => {
	vi.unstubAllGlobals();
	mocks.invalidateAll.mockReset();
	mocks.showUndoToast.mockReset();
});

describe('FeedMenu', () => {
	it('marks every post in the feed done and exposes undo', async () => {
		const fetchMock = vi.fn().mockResolvedValue(
			new Response(JSON.stringify({ undoToken: 'undo-1', changed: 3 }), {
				status: 200,
				headers: { 'content-type': 'application/json' }
			})
		);
		vi.stubGlobal('fetch', fetchMock);
		const screen = await render(FeedMenu, { feed: makeFeed() });

		await screen.getByTestId('feed-menu').click();
		expect(document.body.textContent).not.toContain('Auto-done');

		await screen.getByRole('menuitem', { name: 'Mark all done' }).click();

		expect(fetchMock).toHaveBeenCalledWith(
			'/api/feeds/feed-1',
			expect.objectContaining({
				method: 'POST',
				body: JSON.stringify({ action: 'done-all' })
			})
		);
		expect(mocks.showUndoToast).toHaveBeenCalledWith('Marked feed items done', 'undo-1');
		expect(mocks.invalidateAll).toHaveBeenCalled();
	});
});
