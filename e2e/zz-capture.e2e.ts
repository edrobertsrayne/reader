import { expect, test, type Page } from '@playwright/test';
import {
	OWNER_EMAIL,
	OWNER_PASSWORD,
	rowFor,
	saveArticle,
	signInAsOwner,
	waitForHydration
} from './helpers.ts';
import { APP_ORIGIN, FIXTURE_ORIGIN, PRIVATE_ORIGIN } from './ports.ts';

test.describe.configure({ mode: 'serial' });

async function bookmarkletCode(page: Page): Promise<string> {
	await page.goto('/bookmarklet');
	await waitForHydration(page);

	const href = await page.getByTestId('bookmarklet').getAttribute('href');
	expect(href).toBeTruthy();
	return href!.replace(/^javascript:/, '');
}

/** Mimics clicking the bookmark while sitting on another page, and returns the popup. */
async function runBookmarklet(page: Page, code: string): Promise<Page> {
	// A real bookmark click is a user gesture; grant one so window.open is not treated as a
	// programmatic popup.
	await page.click('body');
	const popup = page.waitForEvent('popup');
	await page.evaluate((source) => {
		(0, eval)(source);
	}, code);
	return popup;
}

test.beforeEach(async ({ page }) => {
	await signInAsOwner(page);
});

test('the bookmarklet saves the current page, shows Saved and closes', async ({ page }) => {
	const code = await bookmarkletCode(page);
	await page.goto(`${FIXTURE_ORIGIN}/bookmarked`);

	const popup = await runBookmarklet(page, code);
	await expect(popup).toHaveURL(/\/save\?url=/);
	await expect(popup.locator('[data-save-status="saved"]')).toBeVisible();
	await expect(popup.getByRole('heading', { name: 'Saved' })).toBeVisible();
	await expect(popup.getByText('A Bookmarked Page')).toBeVisible();
	await expect.poll(() => popup.isClosed()).toBe(true);

	await page.goto('/');
	await expect(rowFor(page, 'A Bookmarked Page')).toHaveCount(1);
});

test('clicking the bookmarklet again reports Already saved', async ({ page }) => {
	const code = await bookmarkletCode(page);
	await page.goto(`${FIXTURE_ORIGIN}/bookmarked`);

	const popup = await runBookmarklet(page, code);
	await expect(popup.locator('[data-save-status="existing"]')).toBeVisible();
	await expect(popup.getByText('Already saved — moved to top')).toBeVisible();
	await expect.poll(() => popup.isClosed()).toBe(true);

	await page.goto('/');
	await expect(rowFor(page, 'A Bookmarked Page')).toHaveCount(1);
	await expect(rowFor(page, 'A Bookmarked Page')).toHaveAttribute('data-status', 'ok', {
		timeout: 30_000
	});

	await rowFor(page, 'A Bookmarked Page').locator('button').first().click();
	await expect(page.getByRole('button', { name: 'Try harder' })).toBeVisible();
});

test('a signed-out popup shows the login form and finishes the save', async ({ page, browser }) => {
	await waitForHydration(page);
	const code = await bookmarkletCode(page);

	const context = await browser.newContext({ baseURL: APP_ORIGIN });
	await context.setExtraHTTPHeaders({ 'cf-connecting-ip': '203.0.113.241' });
	const anonymous = await context.newPage();
	await anonymous.goto(`${FIXTURE_ORIGIN}/bookmarked-login`);

	const popup = await runBookmarklet(anonymous, code);
	await expect(popup.getByRole('heading', { name: 'Sign in to save' })).toBeVisible();
	await popup.getByLabel('Email').fill(OWNER_EMAIL);
	await popup.getByLabel('Password').fill(OWNER_PASSWORD);
	await popup.getByRole('button', { name: 'Sign in' }).click();

	await expect(popup.locator('[data-save-status="saved"]')).toBeVisible({ timeout: 15_000 });
	await expect.poll(() => popup.isClosed()).toBe(true);

	await page.goto('/');
	await expect(rowFor(page, 'A Bookmarked Login Page')).toHaveCount(1);
	await context.close();
});

test('signing in returns to the protected page that asked for it', async ({ browser }) => {
	const context = await browser.newContext({ baseURL: APP_ORIGIN });
	await context.setExtraHTTPHeaders({ 'cf-connecting-ip': '203.0.113.242' });
	const page = await context.newPage();

	await page.goto('/bookmarklet');
	await expect(page).toHaveURL(/\/login\?redirectTo=%2Fbookmarklet/);

	await page.getByLabel('Email').fill(OWNER_EMAIL);
	await page.getByLabel('Password').fill(OWNER_PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();

	await expect(page).toHaveURL('/bookmarklet');
	await expect(page.getByRole('heading', { name: 'Save from anywhere' })).toBeVisible();
	await context.close();
});

test('the popup explains a bad save and stays open', async ({ page }) => {
	const response = await page.goto(`/save?url=${encodeURIComponent(`${FIXTURE_ORIGIN}/feed.xml`)}`);
	const csp = response?.headers()['content-security-policy'] ?? '';
	expect(csp).toContain("frame-ancestors 'none'");

	await expect(page.locator('[data-save-status="error"]')).toContainText(/feed/i);
	await page.waitForTimeout(2_000);
	expect(page.isClosed()).toBe(false);

	await page.goto(`/save?url=${encodeURIComponent('not a url at all')}`);
	await expect(page.locator('[data-save-status="error"]')).toContainText(/valid http or https/i);

	await page.goto(`/save?url=${encodeURIComponent(`${PRIVATE_ORIGIN}/secret`)}`);
	await expect(page.locator('[data-save-status="error"]')).toContainText(
		/private and local addresses/i
	);
});

test('Try harder recovers a JavaScript-rendered article', async ({ page }) => {
	await waitForHydration(page);
	await saveArticle(page, `${FIXTURE_ORIGIN}/rendered`);

	const row = page.getByTestId('inbox-row').first();
	await expect(row).toHaveAttribute('data-status', 'failed', { timeout: 30_000 });
	await row.locator('button').first().click();
	await expect(page.getByText("We couldn't extract this article", { exact: true })).toBeVisible();

	await page.getByTestId('try-harder').click();
	await expect(page.locator('.reader-body')).toContainText(
		'This article only exists after JavaScript runs',
		{ timeout: 60_000 }
	);

	await page.getByRole('tab', { name: 'Info' }).click();
	await expect(page.getByText(/playwright@/)).toBeVisible();

	await page.goto('/');
	await expect(page.getByTestId('inbox-row').first()).toHaveAttribute('data-status', 'ok');
});

test('Try harder blocks requests to a private address and still extracts', async ({
	page,
	request
}) => {
	const before = (await (await request.get(`${FIXTURE_ORIGIN}/__private-hits`)).json()) as {
		hits: number;
		attempts: number;
		images: number;
	};

	await waitForHydration(page);
	await saveArticle(page, `${FIXTURE_ORIGIN}/render-private`);

	const row = page.getByTestId('inbox-row').first();
	await expect(row).toHaveAttribute('data-status', 'failed', { timeout: 30_000 });
	await row.locator('button').first().click();

	await page.getByTestId('try-harder').click();
	await expect(page.locator('.reader-body')).toContainText(
		'This page tried to reach a private address',
		{ timeout: 60_000 }
	);

	const after = (await (await request.get(`${FIXTURE_ORIGIN}/__private-hits`)).json()) as {
		hits: number;
		attempts: number;
		images: number;
	};
	// The page ran and made allowed requests, so the blocked ones were really attempted.
	expect(after.attempts).toBeGreaterThan(before.attempts);
	// Neither the direct private fetch nor the redirect to the private port reached it.
	expect(after.hits).toBe(before.hits);
	// Images are aborted during rendering.
	expect(after.images).toBe(before.images);
});

test('Try harder blocks WebSocket connections to private addresses and still extracts', async ({
	page,
	request
}) => {
	const before = (await (await request.get(`${FIXTURE_ORIGIN}/__private-hits`)).json()) as {
		hits: number;
		attempts: number;
		images: number;
	};

	await waitForHydration(page);
	await saveArticle(page, `${FIXTURE_ORIGIN}/render-websocket`);

	const row = page.getByTestId('inbox-row').first();
	await expect(row).toHaveAttribute('data-status', 'failed', { timeout: 30_000 });
	await row.locator('button').first().click();

	await page.getByTestId('try-harder').click();
	await expect(page.locator('.reader-body')).toContainText('This page tried to open a WebSocket', {
		timeout: 60_000
	});

	const after = (await (await request.get(`${FIXTURE_ORIGIN}/__private-hits`)).json()) as {
		hits: number;
		attempts: number;
		images: number;
	};
	// The page ran and constructed the socket, but the handshake never reached the private server.
	expect(after.hits).toBe(before.hits);
});

test('Try harder stops chunked responses that pass the size cap', async ({ page }) => {
	await waitForHydration(page);
	await saveArticle(page, `${FIXTURE_ORIGIN}/render-chunked`);

	const row = page.getByTestId('inbox-row').first();
	await expect(row).toHaveAttribute('data-status', 'failed', { timeout: 30_000 });
	await row.locator('button').first().click();

	await page.getByTestId('try-harder').click();
	await expect(page.getByText(/rendered page was too large/i)).toBeVisible({ timeout: 60_000 });
});
