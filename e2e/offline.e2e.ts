import { expect, test, type Page } from '@playwright/test';
import { rowFor, saveArticle, signInAsOwner, waitForHydration } from './helpers.ts';
import { FIXTURE_ORIGIN } from './ports.ts';

// The service worker and IndexedDB belong to one browser context, so each test sets up its own.
test.describe.configure({ mode: 'serial' });

const ARTICLE_TITLE = 'The Quiet Web';

type Typography = {
	font: 'serif' | 'sans';
	size: number;
	width: 'narrow' | 'normal' | 'wide';
	lineHeight: 'tight' | 'normal' | 'loose';
};

const WIDTH_CH = { narrow: 52, normal: 62, wide: 78 } as const;

async function ensureExtracted(page: Page): Promise<string> {
	await page.goto('/');
	if ((await rowFor(page, ARTICLE_TITLE).count()) === 0) {
		await saveArticle(page, `${FIXTURE_ORIGIN}/article`);
	}

	const row = rowFor(page, ARTICLE_TITLE);
	await expect(row).toHaveAttribute('data-status', 'ok', { timeout: 30_000 });
	const id = await row.getAttribute('data-item-id');
	expect(id).toBeTruthy();
	return id as string;
}

/** Waits until the page is controlled by the service worker, reloading once if needed. */
async function waitForServiceWorker(page: Page): Promise<void> {
	await page.evaluate(() => navigator.serviceWorker.ready);
	if (await page.evaluate(() => navigator.serviceWorker.controller === null)) {
		await page.reload();
		await waitForHydration(page);
		await page.evaluate(() => navigator.serviceWorker.ready);
	}

	await expect
		.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null))
		.toBe(true);
}

/** Opens the article online (write-through) and waits for the sync to store it in IndexedDB. */
async function cacheArticleOnline(page: Page): Promise<{ id: string; typography: Typography }> {
	const id = await ensureExtracted(page);
	const settings = (await (await page.request.get('/api/settings')).json()) as {
		typography: Typography;
	};

	await rowFor(page, ARTICLE_TITLE).locator('button').first().click();
	await expect(page).toHaveURL(new RegExp(`/item/${id}`));
	await expect(page.locator('.reader-prose h1')).toHaveText(ARTICLE_TITLE);

	await page.goto('/');
	await waitForHydration(page);
	await waitForServiceWorker(page);

	await page.waitForFunction(
		async (itemId) => {
			const names = (await indexedDB.databases()).map((entry) => entry.name ?? '');
			const name = names.find((entry) => entry.startsWith('reader-offline:'));
			if (!name) return false;

			const database = await new Promise<IDBDatabase>((resolve, reject) => {
				const request = indexedDB.open(name);
				request.onsuccess = () => resolve(request.result);
				request.onerror = () => reject(request.error ?? new Error('Could not open the cache'));
			});
			const found = await new Promise<boolean>((resolve) => {
				const request = database
					.transaction('articles', 'readonly')
					.objectStore('articles')
					.get(itemId);
				request.onsuccess = () => resolve(Boolean(request.result));
				request.onerror = () => resolve(false);
			});
			database.close();
			return found;
		},
		id,
		{ timeout: 30_000 }
	);

	return { id, typography: settings.typography };
}

function offlineDatabases(page: Page): Promise<string[]> {
	return page.evaluate(async () => {
		const names = await indexedDB.databases();
		return names
			.map((entry) => entry.name ?? '')
			.filter((name) => name.startsWith('reader-offline:'));
	});
}

function cachedPaths(page: Page): Promise<string[]> {
	return page.evaluate(async () => {
		const paths: string[] = [];
		for (const name of await caches.keys()) {
			const cache = await caches.open(name);
			for (const request of await cache.keys()) paths.push(new URL(request.url).pathname);
		}
		return paths;
	});
}

test.beforeEach(async ({ page }) => {
	await signInAsOwner(page);
});

test('an unsaved network navigation to an item lands on the cached offline reader', async ({
	page,
	context
}) => {
	const { id, typography } = await cacheArticleOnline(page);

	await context.setOffline(true);
	await page.goto(`/item/${id}`);

	await expect(page).toHaveURL(/\/offline\?id=/);
	await expect(page.locator('.reader-prose h1')).toHaveText(ARTICLE_TITLE);
	await expect(page.locator('.reader-body')).toContainText('The quiet web is not a place');
	await expect(page.getByText('Offline', { exact: true }).first()).toBeVisible();

	// The cached Aa typography drives the article styles.
	const style = await page.locator('.reader-prose').getAttribute('style');
	expect(style).toContain(`--read-size: ${typography.size}px`);
	expect(style).toContain(`--read-width: ${WIDTH_CH[typography.width]}ch`);
	expect(style).toContain(typography.font === 'sans' ? 'Inter' : 'Source Serif 4');

	// Read-only: none of the server-backed actions exist offline.
	await expect(page.getByRole('button', { name: 'Mark done' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Pin' })).toHaveCount(0);

	await context.setOffline(false);
});

test('navigating to the saved list offline lands on the offline list and opens the article', async ({
	page,
	context
}) => {
	await cacheArticleOnline(page);

	await context.setOffline(true);

	// The layout reacts to the browser going offline and reroutes in place, no reload needed.
	await expect(page).toHaveURL(/\/offline$/);
	await expect(page.getByRole('heading', { name: 'Saved offline' })).toBeVisible();

	// A full navigation still falls back through the service worker.
	await page.goto('/saved');

	await expect(page).toHaveURL(/\/offline$/);
	await expect(page.getByRole('heading', { name: 'Saved offline' })).toBeVisible();

	const link = page.getByRole('link', { name: new RegExp(ARTICLE_TITLE) });
	await expect(link).toBeVisible();
	await link.click();

	await expect(page).toHaveURL(/\/offline\?id=/);
	await expect(page.locator('.reader-prose h1')).toHaveText(ARTICLE_TITLE);

	await context.setOffline(false);
});

test('cache storage holds only the shell, never authenticated or api responses', async ({
	page
}) => {
	const { id } = await cacheArticleOnline(page);
	await page.goto('/saved');
	await page.goto('/settings');
	await waitForHydration(page);

	const paths = await cachedPaths(page);

	expect(paths.length).toBeGreaterThan(0);
	expect(paths).toContain('/offline');
	expect(paths.some((path) => path.startsWith('/_app/'))).toBe(true);
	expect(paths.some((path) => path.startsWith('/api/'))).toBe(false);
	for (const forbidden of ['/', '/login', `/item/${id}`]) {
		expect(paths, forbidden).not.toContain(forbidden);
	}
});

test('signing out deletes the cached articles and the user pointer', async ({ page }) => {
	await cacheArticleOnline(page);
	expect(await offlineDatabases(page)).toHaveLength(1);
	expect(await page.evaluate(() => localStorage.getItem('reader:offline-user'))).not.toBeNull();

	await page.getByRole('button', { name: 'Sign out' }).first().click();
	await expect(page).toHaveURL('/login');

	await expect.poll(() => offlineDatabases(page)).toHaveLength(0);
	expect(await page.evaluate(() => localStorage.getItem('reader:offline-user'))).toBeNull();
});
