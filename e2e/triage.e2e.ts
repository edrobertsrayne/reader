import { expect, test, type Page } from '@playwright/test';
import {
	advanceClock,
	clockNow,
	resetClock,
	rowFor,
	saveViaApi,
	signInAsOwner,
	waitForHydration
} from './helpers.ts';
import { APP_ORIGIN, FIXTURE_ORIGIN } from './ports.ts';

test.describe.configure({ mode: 'serial' });

async function openInbox(page: Page): Promise<void> {
	await page.goto('/');
	await waitForHydration(page);
}

async function saveAll(page: Page, paths: string[], titles: string[]): Promise<void> {
	for (const path of paths) {
		await saveViaApi(page, `${FIXTURE_ORIGIN}${path}`);
	}
	await openInbox(page);
	for (const title of titles) {
		await expect(rowFor(page, title)).toHaveAttribute('data-status', 'ok', { timeout: 30_000 });
	}
}

test.beforeEach(async ({ page }) => {
	await signInAsOwner(page);
	await resetClock(page);
});

test('e marks done, the Done view shows it, and z restores it to the same place', async ({
	page
}) => {
	await saveAll(
		page,
		['/triage/one', '/triage/two', '/triage/three'],
		['Triage One', 'Triage Two', 'Triage Three']
	);

	const rows = page.getByTestId('inbox-row');
	await expect(rows.first()).toContainText('Triage Three');
	await page.keyboard.press('j');
	await expect(rowFor(page, 'Triage Two').locator('button[aria-current="true"]')).toBeVisible();

	await page.keyboard.press('e');
	await expect(rowFor(page, 'Triage Two')).toHaveCount(0);
	await expect(page.getByText('Moved to Done')).toBeVisible();

	await page.keyboard.press('g');
	await page.keyboard.press('d');
	await expect(page).toHaveURL('/done');
	await expect(page.getByTestId('inbox-row').first()).toContainText('Triage Two');

	await page.keyboard.press('g');
	await page.keyboard.press('i');
	await expect(page).toHaveURL('/');
	await expect(rowFor(page, 'Triage Two')).toHaveCount(0);

	await page.keyboard.press('z');
	await expect(rowFor(page, 'Triage Two')).toBeVisible();
	await expect(page.getByTestId('inbox-row').nth(1)).toContainText('Triage Two');
});

test('desktop actions replace row preview text without covering the title', async ({ page }) => {
	await saveAll(
		page,
		['/triage/one', '/triage/two', '/triage/three'],
		['Triage One', 'Triage Two', 'Triage Three']
	);
	await page.setViewportSize({ width: 1181, height: 900 });
	await page.mouse.move(0, 0);

	const selected = page.getByTestId('inbox-row').first();
	const hovered = rowFor(page, 'Triage Two');
	const preview = hovered.getByTestId('row-excerpt');

	await expect(selected).toContainText('Triage Three');
	await expect(selected.locator('button[aria-current="true"]')).toBeVisible();
	await expect(selected.getByTestId('row-excerpt')).toBeHidden();
	await expect(selected.locator('[data-triage="done"]')).toBeVisible();

	await expect(preview).toBeVisible();
	await hovered.hover();
	await expect(preview).toBeHidden();
	await page.mouse.move(0, 0);
	await expect(preview).toBeVisible();

	await page.keyboard.press('j');
	await expect(hovered.locator('button[aria-current="true"]')).toBeVisible();
	await expect(preview).toBeHidden();

	await page.setViewportSize({ width: 1024, height: 800 });
	const titleBox = await hovered.locator('span.text-md').boundingBox();
	const doneBox = await hovered.locator('[data-triage="done"]').boundingBox();
	expect(titleBox).not.toBeNull();
	expect(doneBox).not.toBeNull();
	expect(titleBox!.x + titleBox!.width).toBeLessThanOrEqual(doneBox!.x);
});

test('Escape from search returns to the row selected before it', async ({ page }) => {
	await saveAll(
		page,
		['/triage/one', '/triage/two', '/triage/three'],
		['Triage One', 'Triage Two', 'Triage Three']
	);

	await page.goto('/');
	await waitForHydration(page);
	const rows = page.getByTestId('inbox-row');
	await expect(rows.first().locator('button[aria-current="true"]')).toBeVisible();

	await page.keyboard.press('j');
	await expect(rows.nth(1).locator('button[aria-current="true"]')).toBeVisible();
	const selectedId = await rows.nth(1).getAttribute('data-item-id');
	expect(selectedId).toBeTruthy();

	await page.keyboard.press('/');
	await expect(page).toHaveURL(/\/search$/);
	await page.keyboard.press('Escape');

	await expect(page).toHaveURL((url) => url.searchParams.get('sel') === selectedId);
	await expect(
		page.locator(`[data-item-id="${selectedId}"] button[aria-current="true"]`)
	).toBeVisible();
});

test('the toast Undo restores the item with the mouse', async ({ page }) => {
	await saveAll(page, ['/triage/toast'], ['Triage Toast']);

	await page.keyboard.press('e');
	await expect(rowFor(page, 'Triage Toast')).toHaveCount(0);

	await page.locator('[data-sonner-toast]').first().getByRole('button', { name: 'Undo' }).click();
	await expect(rowFor(page, 'Triage Toast')).toBeVisible();
});

test('a pinned item stays in Pinned when it is also done', async ({ page }) => {
	await saveAll(page, ['/triage/five'], ['Triage Five']);

	await page.keyboard.press('p');
	await expect(rowFor(page, 'Triage Five')).toHaveAttribute('data-pinned', 'true');

	await page.keyboard.press('g');
	await page.keyboard.press('p');
	await expect(page).toHaveURL('/pinned');
	await expect(rowFor(page, 'Triage Five')).toBeVisible();

	await page.keyboard.press('g');
	await page.keyboard.press('i');
	await expect(page).toHaveURL('/');
	await expect(page.getByTestId('inbox-row').first()).toBeVisible();
	await page.keyboard.press('e');
	await expect(rowFor(page, 'Triage Five')).toHaveCount(0);

	await page.keyboard.press('g');
	await page.keyboard.press('p');
	await expect(rowFor(page, 'Triage Five')).toBeVisible();
	await expect(rowFor(page, 'Triage Five')).toHaveAttribute('data-state', 'done');

	await page.keyboard.press('g');
	await page.keyboard.press('d');
	await expect(rowFor(page, 'Triage Five')).toBeVisible();
});

test('bulk select three, mark done, and undo restores all three as one action', async ({
	page
}) => {
	await saveAll(
		page,
		['/triage/six', '/triage/seven', '/triage/eight'],
		['Triage Six', 'Triage Seven', 'Triage Eight']
	);

	await page.keyboard.press('x');
	await page.keyboard.press('j');
	await page.keyboard.press('x');
	await page.keyboard.press('j');
	await page.keyboard.press('x');

	const bulkBar = page.getByTestId('bulk-bar');
	await expect(bulkBar).toContainText('3 selected');

	await bulkBar.getByRole('button', { name: 'Done' }).click();
	for (const title of ['Triage Six', 'Triage Seven', 'Triage Eight']) {
		await expect(rowFor(page, title)).toHaveCount(0);
	}
	await expect(bulkBar).toBeHidden();

	await page.keyboard.press('z');
	for (const title of ['Triage Six', 'Triage Seven', 'Triage Eight']) {
		await expect(rowFor(page, title)).toBeVisible();
	}
});

test('a refresh inserts a newly saved item without moving the selection', async ({ page }) => {
	await saveAll(page, ['/triage/two', '/triage/three'], ['Triage Two', 'Triage Three']);

	const rows = page.getByTestId('inbox-row');
	await page.keyboard.press('j');
	const selected = rows.nth(1);
	await expect(selected.locator('button[aria-current="true"]')).toBeVisible();
	const selectedId = await selected.getAttribute('data-item-id');

	await saveViaApi(page, `${FIXTURE_ORIGIN}/triage/refresh`);
	await page.evaluate(() => window.dispatchEvent(new Event('focus')));

	await expect(rows.first()).toContainText('Triage Refresh');
	await expect(
		page.locator(`[data-item-id="${selectedId}"] button[aria-current="true"]`)
	).toBeVisible();
});

test('on a phone the tab bar and info sheet open and close, and done works in the reader', async ({
	page
}) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await saveAll(page, ['/triage/four', '/triage/five'], ['Triage Four', 'Triage Five']);

	await expect(page.locator('aside').first()).toBeHidden();

	const tabs = page.getByRole('navigation', { name: 'Main' });
	await tabs.getByRole('link', { name: 'Saved', exact: true }).click();
	await expect(page).toHaveURL('/saved');

	await openInbox(page);
	const title = 'Triage Five';
	await rowFor(page, title).locator('button').first().click();
	await expect(page).toHaveURL(/\/item\//);

	const info = page.getByTestId('info-panel');
	await expect(info).toBeHidden();
	await page.getByRole('button', { name: 'Toggle info panel' }).click();
	await expect(info).toBeVisible();
	await info.getByRole('button', { name: 'Close info panel' }).click();
	await expect(info).toBeHidden();

	await page.getByTestId('reader-done').click();
	await expect(page.getByText('Moved to Done').first()).toBeVisible();

	await page.keyboard.press('g');
	await page.keyboard.press('i');
	await expect(rowFor(page, title)).toHaveCount(0);
});

test('e in the reader marks done and opens the next inbox item', async ({ page }) => {
	await saveAll(page, ['/triage/two', '/triage/one'], ['Triage Two', 'Triage One']);

	await expect(page.getByTestId('inbox-row').first()).toContainText('Triage One');
	await rowFor(page, 'Triage One').locator('button').first().click();
	await expect(page.locator('.reader-prose h1')).toHaveText('Triage One');

	await page.keyboard.press('e');
	await expect(page.locator('.reader-prose h1')).toHaveText('Triage Two');

	await page.keyboard.press('g');
	await page.keyboard.press('d');
	await expect(rowFor(page, 'Triage One')).toBeVisible();
});

test('undo does nothing once the clock has moved past the window', async ({ page }) => {
	await saveAll(page, ['/triage/one'], ['Triage One']);

	await expect(page.getByTestId('inbox-row').first()).toContainText('Triage One');
	await page.keyboard.press('e');
	await expect(rowFor(page, 'Triage One')).toHaveCount(0);

	await advanceClock(page, 10_000);
	await page.keyboard.press('z');
	await page.waitForTimeout(500);

	await expect(rowFor(page, 'Triage One')).toHaveCount(0);
	await page.keyboard.press('g');
	await page.keyboard.press('d');
	await expect(rowFor(page, 'Triage One')).toBeVisible();
});

test('snooze tomorrow leaves the inbox and wakes at the top after 08:00', async ({ page }) => {
	await saveAll(page, ['/triage/four'], ['Triage Four']);

	const optionsResponse = await page.request.get('/api/triage/snooze');
	expect(optionsResponse.ok()).toBe(true);
	const options = (await optionsResponse.json()) as {
		options: Array<{ preset: string; at: string }>;
	};
	const tomorrow = options.options.find((option) => option.preset === 'tomorrow');
	expect(tomorrow).toBeTruthy();

	await expect(page.getByTestId('inbox-row').first()).toContainText('Triage Four');
	await page.keyboard.press('b');
	await expect(page.getByRole('menuitem', { name: /Tomorrow/ })).toBeVisible();
	await page.getByRole('menuitem', { name: /Tomorrow/ }).click();

	await expect(rowFor(page, 'Triage Four')).toHaveCount(0);

	const now = await clockNow(page);
	await advanceClock(page, new Date(tomorrow!.at).getTime() - now.getTime() + 60_000);

	await openInbox(page);
	await expect(page.getByTestId('inbox-row').first()).toContainText('Triage Four');

	// Leave the database as later specs expect: no inbox item stamped in the future.
	await page.keyboard.press('e');
	await expect(rowFor(page, 'Triage Four')).toHaveCount(0);
	await resetClock(page);
});

test('the clock endpoint requires a signed-in session', async ({ browser }) => {
	const context = await browser.newContext();
	const post = await context.request.post(`${APP_ORIGIN}/api/test/clock`, {
		data: { advanceMs: 1_000 }
	});
	expect(post.status()).toBe(401);

	const get = await context.request.get(`${APP_ORIGIN}/api/test/clock`);
	expect(get.status()).toBe(401);

	await context.close();
});
