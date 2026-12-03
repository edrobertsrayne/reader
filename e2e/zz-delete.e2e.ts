import { expect, test, type Page } from '@playwright/test';
import { rowFor, saveViaApi, signInAsOwner, waitForHydration } from './helpers.ts';
import { FIXTURE_ORIGIN } from './ports.ts';

test.describe.configure({ mode: 'serial' });

async function openInbox(page: Page): Promise<void> {
	await page.goto('/');
	await waitForHydration(page);
}

function dialog(page: Page) {
	return page.getByRole('alertdialog');
}

/** Saves a fixture article and waits for its row to be extractable on the inbox. */
async function saveAndOpen(page: Page, slug: string): Promise<string> {
	const title = `Feed Article ${slug}`;
	const id = await saveViaApi(page, `${FIXTURE_ORIGIN}/feed-article/${slug}`);
	await openInbox(page);
	await expect(rowFor(page, title)).toHaveAttribute('data-status', 'ok', { timeout: 30_000 });
	return id;
}

async function openDeleteDialog(page: Page, title: string): Promise<void> {
	const row = rowFor(page, title);
	await row.hover();
	await row.locator('[data-triage="delete"]').click();
	await expect(dialog(page)).toBeVisible();
}

async function openReader(page: Page, title: string): Promise<void> {
	await rowFor(page, title).locator('button').first().click();
	await expect(page).toHaveURL(/\/item\//);
	await expect(page.locator('.reader-prose h1')).toHaveText(title);
}

test.beforeEach(async ({ page }) => {
	await signInAsOwner(page);
});

test('Cancel leaves the row in place, including after a reload', async ({ page }) => {
	const title = 'Feed Article delete-cancel';
	await saveAndOpen(page, 'delete-cancel');

	await openDeleteDialog(page, title);
	await dialog(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(dialog(page)).toBeHidden();

	await expect(rowFor(page, title)).toBeVisible();
	await page.reload();
	await waitForHydration(page);
	await expect(rowFor(page, title)).toBeVisible();
});

test('confirming deletes the item, offers no Undo, and z cannot restore it', async ({ page }) => {
	const title = 'Feed Article delete-confirm';
	const id = await saveAndOpen(page, 'delete-confirm');

	await openDeleteDialog(page, title);
	await page.getByTestId('delete-confirm').click();

	await expect(rowFor(page, title)).toHaveCount(0);
	await expect(page.getByText('Deleted', { exact: true })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Undo' })).toHaveCount(0);

	await page.reload();
	await waitForHydration(page);
	await expect(rowFor(page, title)).toHaveCount(0);

	const reader = await page.request.get(`/item/${id}`);
	expect(reader.status()).toBe(404);

	await page.keyboard.press('z');
	await page.waitForTimeout(400);
	await expect(rowFor(page, title)).toHaveCount(0);
});

test('deleting from the reader advances to the next item, and Back skips the deleted one', async ({
	page
}) => {
	const olderTitle = 'Feed Article delete-next-older';
	const newerTitle = 'Feed Article delete-next-newer';

	// Saved in this order, the newer item sits at the top of the inbox.
	const olderId = await saveAndOpen(page, 'delete-next-older');
	const newerId = await saveAndOpen(page, 'delete-next-newer');
	expect(olderId).not.toBe(newerId);

	await openReader(page, newerTitle);
	await page.getByTestId('reader-delete').click();
	await expect(dialog(page)).toBeVisible();
	await page.getByTestId('delete-confirm').click();

	await expect(page).toHaveURL(new RegExp(`/item/${olderId}$`));
	await expect(page.locator('.reader-prose h1')).toHaveText(olderTitle);

	await page.goBack();
	await expect(page).not.toHaveURL(new RegExp(`/item/${newerId}$`));
});

test('with the dialog open, e does nothing and Escape closes without leaving the reader', async ({
	page
}) => {
	const title = 'Feed Article delete-guard';
	await saveAndOpen(page, 'delete-guard');

	await openReader(page, title);
	const url = page.url();

	await page.getByTestId('reader-delete').click();
	await expect(dialog(page)).toBeVisible();

	await page.keyboard.press('e');
	await page.waitForTimeout(400);
	await expect(dialog(page)).toBeVisible();
	await expect(page).toHaveURL(url);

	await page.keyboard.press('Escape');
	await expect(dialog(page)).toBeHidden();
	await expect(page).toHaveURL(url);

	// `e` did not mark it done: the item is still in the inbox.
	await openInbox(page);
	await expect(rowFor(page, title)).toBeVisible();
	await expect(rowFor(page, title)).toHaveAttribute('data-state', 'inbox');
});
