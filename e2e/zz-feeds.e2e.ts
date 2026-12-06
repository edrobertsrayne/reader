import { expect, test, type Page } from '@playwright/test';
import {
	advanceClock,
	resetClock,
	rowFor,
	saveViaApi,
	signInAsOwner,
	waitForHydration
} from './helpers.ts';
import { FIXTURE_ORIGIN } from './ports.ts';

const HALF_HOUR = 30 * 60 * 1000;

test.describe.configure({ mode: 'serial' });

async function resetFeeds(page: Page): Promise<void> {
	const response = await page.request.post('/api/test/feeds', { data: {} });
	expect(response.ok()).toBe(true);
	const fixture = await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/reset`);
	expect(fixture.ok()).toBe(true);
}

async function openInbox(page: Page): Promise<void> {
	await page.goto('/');
	await waitForHydration(page);
}

async function subscribeViaApi(page: Page, path: string): Promise<string> {
	const response = await page.request.post('/api/feeds', {
		data: { url: `${FIXTURE_ORIGIN}${path}` }
	});
	expect(response.ok()).toBe(true);
	const body = (await response.json()) as {
		status: string;
		feed: { id: string; title: string };
	};
	expect(body.status).toBe('subscribed');
	return body.feed.id;
}

async function feedItemIds(page: Page): Promise<string[]> {
	const response = await page.request.get('/api/items?view=all');
	expect(response.ok()).toBe(true);
	const body = (await response.json()) as { items: Array<{ id: string; feedId: string | null }> };
	return body.items.filter((item) => item.feedId).map((item) => item.id);
}

test.beforeEach(async ({ page }) => {
	await signInAsOwner(page);
	await resetClock(page);
	await resetFeeds(page);
	await openInbox(page);
});

test('subscribing by site URL imports ten items and creates a feed folder with its favicon', async ({
	page
}) => {
	await page.keyboard.press('Shift+A');
	const dialog = page.getByRole('dialog', { name: 'Add feed' });
	await expect(dialog).toBeVisible();
	await dialog.getByLabel('Feed or site URL').fill(`${FIXTURE_ORIGIN}/feeds/site`);
	await dialog.getByRole('button', { name: 'Add feed' }).click();
	await expect(dialog).toBeHidden({ timeout: 30_000 });

	await expect(page.getByTestId('inbox-row')).toHaveCount(10, { timeout: 30_000 });

	const sidebar = page.locator('aside').first();
	const feedLink = sidebar.getByRole('link', { name: /Fixture Feed/ });
	await expect(feedLink).toBeVisible();

	const favicon = feedLink.locator('img');
	await expect(favicon).toBeVisible();
	const source = await favicon.getAttribute('src');
	expect(source).toMatch(/^\/api\/feeds\/[^/]+\/favicon$/);

	const faviconResponse = await page.request.get(source ?? '');
	expect(faviconResponse.ok()).toBe(true);
	expect(faviconResponse.headers()['content-type']).toContain('image/png');
	const bytes = await faviconResponse.body();
	expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');

	await feedLink.click();
	await expect(page).toHaveURL(/\/feeds\/[^/]+$/);
	await expect(page.getByTestId('feed-page')).toBeVisible();
	await expect(page.getByTestId('inbox-row')).toHaveCount(10);

	await sidebar.getByRole('button', { name: 'Feed', exact: true }).click();
	await expect(dialog).toBeVisible();
});

test('switching feeds replaces the items shown', async ({ page }) => {
	const rssFeedId = await subscribeViaApi(page, '/feeds/rss.xml');
	const atomFeedId = await subscribeViaApi(page, '/feeds/atom.xml');
	await openInbox(page);

	const sidebar = page.locator('aside').first();
	await sidebar.getByRole('link', { name: /Fixture Feed/ }).click();
	await expect(page).toHaveURL(`/feeds/${rssFeedId}`);
	await expect(page.getByTestId('inbox-row')).toHaveCount(10);

	await sidebar.getByRole('link', { name: /Fixture Atom/ }).click();
	await expect(page).toHaveURL(`/feeds/${atomFeedId}`);
	await expect(page.getByTestId('inbox-row')).toHaveCount(2);
	await expect(page.getByTestId('inbox-row').filter({ hasText: 'Feed Post' })).toHaveCount(0);

	await sidebar.getByRole('link', { name: /Fixture Feed/ }).click();
	await expect(page).toHaveURL(`/feeds/${rssFeedId}`);
	await expect(page.getByTestId('inbox-row')).toHaveCount(10);
	await expect(page.getByTestId('inbox-row').filter({ hasText: 'Atom Post' })).toHaveCount(0);
});

test('a site with two advertised feeds lets the owner choose', async ({ page }) => {
	await page.keyboard.press('Shift+A');
	const dialog = page.getByRole('dialog', { name: 'Add feed' });
	await dialog.getByLabel('Feed or site URL').fill(`${FIXTURE_ORIGIN}/feeds/site-two`);
	await dialog.getByRole('button', { name: 'Add feed' }).click();

	await expect(dialog.getByText('This site has several feeds')).toBeVisible();
	await dialog.getByRole('radio').nth(1).check();
	await dialog.getByRole('button', { name: 'Add feed' }).click();
	await expect(dialog).toBeHidden({ timeout: 30_000 });

	const feedLink = page
		.locator('aside')
		.first()
		.getByRole('link', { name: /Fixture Atom/ });
	await expect(feedLink).toBeVisible();
	await expect(page.getByTestId('inbox-row')).toHaveCount(2, { timeout: 30_000 });
});

test('a new entry appears on the next poll and an edited title does not duplicate', async ({
	page
}) => {
	await subscribeViaApi(page, '/feeds/rss.xml');
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(10, { timeout: 30_000 });

	await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/add`);
	await advanceClock(page, HALF_HOUR);
	await openInbox(page);

	await expect(page.getByTestId('inbox-row')).toHaveCount(11, { timeout: 30_000 });
	await expect(page.locator('a[href$="/feed-article/new-1"]').first()).toBeAttached();

	await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/rename`);
	await advanceClock(page, HALF_HOUR);
	await openInbox(page);

	await expect(page.getByTestId('inbox-row')).toHaveCount(11);
});

test('an unchanged feed answers 304 and adds no items', async ({ page }) => {
	await subscribeViaApi(page, '/feeds/etag.xml');
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(2, { timeout: 30_000 });

	await advanceClock(page, HALF_HOUR);
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(2);

	const stats = (await (
		await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/stats`)
	).json()) as { etagRequests: number; etagNotModified: number };
	expect(stats.etagRequests).toBeGreaterThanOrEqual(2);
	expect(stats.etagNotModified).toBeGreaterThanOrEqual(1);
});

test('subscribing to a site twice says the feed is already there', async ({ page }) => {
	await subscribeViaApi(page, '/feeds/rss.xml');
	await openInbox(page);

	await page.keyboard.press('Shift+A');
	const dialog = page.getByRole('dialog', { name: 'Add feed' });
	await dialog.getByLabel('Feed or site URL').fill(`${FIXTURE_ORIGIN}/feeds/site`);
	await dialog.getByRole('button', { name: 'Add feed' }).click();

	await expect(dialog.getByRole('status')).toContainText('already subscribed to Fixture Feed');
});

test('a feed entry whose URL was already saved is skipped', async ({ page }) => {
	await saveViaApi(page, `${FIXTURE_ORIGIN}/article`);
	await subscribeViaApi(page, '/feeds/rss.xml');
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(11, { timeout: 30_000 });

	await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/add-saved`);
	await advanceClock(page, HALF_HOUR);
	await openInbox(page);

	await expect(page.getByTestId('inbox-row')).toHaveCount(11);
	await expect(page.getByTestId('inbox-row').filter({ hasText: 'The Quiet Web' })).toHaveCount(1);

	await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/add`);
	await advanceClock(page, HALF_HOUR);
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(12);
});

test('the feed menu marks every post done, including pinned, opened and snoozed, with undo', async ({
	page
}) => {
	const feedId = await subscribeViaApi(page, '/feeds/rss.xml');
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(10, { timeout: 30_000 });

	const ids = await feedItemIds(page);
	expect(ids).toHaveLength(10);
	const pinnedId = ids[0];
	const readId = ids[1];
	const snoozedId = ids[2];
	const snoozeOptions = (await (await page.request.get('/api/triage/snooze')).json()) as {
		options: Array<{ at: string }>;
	};

	await page.request.post('/api/triage', { data: { action: 'pin', ids: [pinnedId] } });
	await page.request.post(`/api/items/${readId}`, { data: { action: 'read' } });
	await page.request.post('/api/triage', {
		data: { action: 'snooze', ids: [snoozedId], until: snoozeOptions.options[0].at }
	});

	await page.goto(`/feeds/${feedId}`);
	await waitForHydration(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(10);
	await page.getByTestId('feed-menu').click();
	await page.getByRole('menuitem', { name: 'Mark all done' }).click();

	await expect(page.getByText('Marked feed items done')).toBeVisible();
	await expect(page.locator('[data-testid="inbox-row"][data-state="done"]')).toHaveCount(10);

	await page.locator('[data-sonner-toast]').first().getByRole('button', { name: 'Undo' }).click();
	await expect(page.locator(`[data-item-id="${pinnedId}"]`)).toHaveAttribute('data-state', 'inbox');
	await expect(page.locator(`[data-item-id="${readId}"]`)).toHaveAttribute('data-state', 'inbox');
	await expect(page.locator(`[data-item-id="${snoozedId}"]`)).toHaveAttribute(
		'data-state',
		'snoozed'
	);

	await page.getByTestId('feed-menu').click();
	await page.getByRole('menuitem', { name: 'Mark all done' }).click();
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(0);

	await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/add`);
	await advanceClock(page, HALF_HOUR);
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(1, { timeout: 30_000 });
});

test('unsubscribe keeps the pinned item, and undo restores the feed and its items', async ({
	page
}) => {
	const feedId = await subscribeViaApi(page, '/feeds/rss.xml');
	await page.goto(`/feeds/${feedId}`);
	await waitForHydration(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(10, { timeout: 30_000 });

	const first = page.getByTestId('inbox-row').first();
	const pinnedId = await first.getAttribute('data-item-id');
	expect(pinnedId).toBeTruthy();
	await page.request.post('/api/triage', { data: { action: 'pin', ids: [pinnedId] } });

	await page.goto(`/item/${pinnedId}`);
	await waitForHydration(page);
	await page.getByTestId('info-panel').getByRole('button', { name: 'Unsubscribe' }).click();

	await expect(page).toHaveURL('/');
	await expect(page.getByText('Unsubscribed from Fixture Feed')).toBeVisible();
	await expect(
		page
			.locator('aside')
			.first()
			.getByRole('link', { name: /Fixture Feed/ })
	).toHaveCount(0);
	await expect(page.getByTestId('inbox-row')).toHaveCount(1);
	await expect(page.locator(`[data-item-id="${pinnedId}"]`)).toBeVisible();

	await page.locator('[data-sonner-toast]').first().getByRole('button', { name: 'Undo' }).click();
	const feedLink = page
		.locator('aside')
		.first()
		.getByRole('link', { name: /Fixture Feed/ });
	await expect(feedLink).toBeVisible({ timeout: 15_000 });
	await feedLink.click();
	await expect(page.getByTestId('inbox-row')).toHaveCount(10, { timeout: 30_000 });
});

test('a feed entry whose page canonical matches a saved item does not resurrect it', async ({
	page
}) => {
	const savedId = await saveViaApi(page, `${FIXTURE_ORIGIN}/article`);
	await openInbox(page);
	await expect(rowFor(page, 'The Quiet Web')).toHaveAttribute('data-status', 'ok', {
		timeout: 30_000
	});
	await page.request.post('/api/triage', { data: { action: 'done', ids: [savedId] } });

	await subscribeViaApi(page, '/feeds/rss.xml');
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(10, { timeout: 30_000 });

	await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/add-canonical-saved`);
	await advanceClock(page, HALF_HOUR);
	await openInbox(page);

	// The entry was discarded instead of merging into and reopening the done article.
	await expect(page.getByTestId('inbox-row')).toHaveCount(10, { timeout: 30_000 });
	await expect(page.locator(`[data-item-id="${savedId}"]`)).toHaveCount(0);

	// Two more polls must not insert it again.
	await advanceClock(page, HALF_HOUR);
	await advanceClock(page, HALF_HOUR);

	await page.goto('/done');
	await waitForHydration(page);
	await expect(page.locator(`[data-item-id="${savedId}"]`)).toHaveAttribute('data-state', 'done');

	const all = (await (await page.request.get('/api/items?view=all')).json()) as {
		items: Array<{ id: string; title: string; state: string }>;
	};
	const quiet = all.items.filter((item) => item.title === 'The Quiet Web');
	expect(quiet).toHaveLength(1);
	expect(quiet[0]).toMatchObject({ id: savedId, state: 'done' });
});

test('a no-GUID feed does not re-insert entries whose page canonical matches a saved item', async ({
	page
}) => {
	const savedId = await saveViaApi(page, `${FIXTURE_ORIGIN}/article`);
	await openInbox(page);
	await expect(rowFor(page, 'The Quiet Web')).toHaveAttribute('data-status', 'ok', {
		timeout: 30_000
	});
	await page.request.post('/api/triage', { data: { action: 'done', ids: [savedId] } });

	await subscribeViaApi(page, '/feeds/noguid.xml');
	await advanceClock(page, HALF_HOUR);
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(0, { timeout: 30_000 });

	await advanceClock(page, HALF_HOUR);
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(0);

	const all = (await (await page.request.get('/api/items?view=all')).json()) as {
		items: Array<{ id: string; title: string; state: string }>;
	};
	const quiet = all.items.filter((item) => item.title === 'The Quiet Web');
	expect(quiet).toHaveLength(1);
	expect(quiet[0]).toMatchObject({ id: savedId, state: 'done' });
});

test('a failing feed shows a sidebar badge and its error in the menu', async ({ page }) => {
	const feedId = await subscribeViaApi(page, '/feeds/flaky.xml');
	await openInbox(page);
	await expect(page.getByTestId('inbox-row')).toHaveCount(2, { timeout: 30_000 });

	await page.request.get(`${FIXTURE_ORIGIN}/feeds/control/fail`);
	await advanceClock(page, HALF_HOUR);
	await openInbox(page);

	await expect(page.getByTestId('feed-error')).toBeVisible();
	await page.goto(`/feeds/${feedId}`);
	await waitForHydration(page);
	await page.getByTestId('feed-menu').click();
	await page.getByRole('menuitem', { name: /View errors/ }).click();
	await expect(page.getByTestId('feed-errors')).toContainText('The feed returned HTTP 500.');
});

test('OPML import subscribes each feed through the same path and reports duplicates and failures', async ({
	page
}) => {
	await subscribeViaApi(page, '/feeds/rss.xml');

	const opml = `<?xml version="1.0" encoding="UTF-8"?>
<opml version="2.0"><head><title>Subscriptions</title></head><body>
<outline text="Already here" xmlUrl="${FIXTURE_ORIGIN}/feeds/rss.xml" />
<outline text="Atom" xmlUrl="${FIXTURE_ORIGIN}/feeds/atom.xml" />
<outline text="Broken" xmlUrl="${FIXTURE_ORIGIN}/feeds/broken.xml" />
</body></opml>`;

	await page.keyboard.press('Shift+A');
	const dialog = page.getByRole('dialog', { name: 'Add feed' });
	await dialog.getByTestId('opml-input').setInputFiles({
		name: 'feeds.opml',
		mimeType: 'text/xml',
		buffer: Buffer.from(opml)
	});

	const report = dialog.getByTestId('opml-report');
	await expect(report).toContainText('Imported 1 feed', { timeout: 30_000 });
	await expect(report).toContainText('skipped 1 duplicate');
	await expect(report).toContainText('failed 1');

	await expect(
		page
			.locator('aside')
			.first()
			.getByRole('link', { name: /Fixture Atom/ })
	).toBeVisible();
});
