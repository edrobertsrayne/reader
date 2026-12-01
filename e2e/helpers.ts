import { expect, type Page } from '@playwright/test';

export const OWNER_EMAIL = 'owner@example.com';
export const OWNER_PASSWORD = 'correct-horse-battery';

let signInAttempts = 0;

export async function waitForHydration(page: Page): Promise<void> {
	await page.waitForFunction(() => document.documentElement.dataset.hydrated === 'true');
}

/**
 * Signs in as the owner, creating the owner first when the database is fresh. Each call uses its
 * own client IP so better-auth's sign-in rate limit never trips across a long suite.
 */
export async function signInAsOwner(page: Page): Promise<void> {
	signInAttempts += 1;
	await page
		.context()
		.setExtraHTTPHeaders({ 'cf-connecting-ip': `203.0.113.${signInAttempts % 250}` });

	await page.goto('/login');

	if ((await page.getByRole('button', { name: 'Create account' }).count()) > 0) {
		await page.getByLabel('Name').fill('Ed');
		await page.getByLabel('Email').fill(OWNER_EMAIL);
		await page.getByLabel('Password').fill(OWNER_PASSWORD);
		await page.getByRole('button', { name: 'Create account' }).click();
	} else {
		await page.getByLabel('Email').fill(OWNER_EMAIL);
		await page.getByLabel('Password').fill(OWNER_PASSWORD);
		await page.getByRole('button', { name: 'Sign in' }).click();
	}

	await expect(page).toHaveURL('/');
	await waitForHydration(page);
}

export function saveDialog(page: Page) {
	return page.getByRole('dialog', { name: 'Save article' });
}

/** Opens the save dialog with `a`. */
export async function openSaveDialog(page: Page): Promise<void> {
	await waitForHydration(page);
	await page.keyboard.press('a');
	await expect(saveDialog(page)).toBeVisible();
}

/** Submits the save dialog and waits for it to close (success) or returns its error. */
export async function submitSave(page: Page, url: string): Promise<string | null> {
	const dialog = saveDialog(page);
	await dialog.getByLabel('URL').fill(url);
	await dialog.getByRole('button', { name: 'Save article' }).click();

	const error = dialog.getByRole('alert');
	const closed = dialog
		.waitFor({ state: 'hidden' })
		.then(() => 'closed' as const)
		.catch(() => null);
	const failed = error
		.waitFor({ state: 'visible' })
		.then(() => 'error' as const)
		.catch(() => null);

	const outcome = await Promise.race([closed, failed]);
	if (outcome === 'error') return (await error.textContent()) ?? '';

	await expect(dialog).toBeHidden();
	return null;
}

export async function saveArticle(page: Page, url: string): Promise<void> {
	await openSaveDialog(page);
	const error = await submitSave(page, url);
	expect(error).toBeNull();
}

export function rowFor(page: Page, text: string | RegExp) {
	return page.getByTestId('inbox-row').filter({ hasText: text }).first();
}

export async function waitForRowStatus(
	page: Page,
	text: string | RegExp,
	status: string
): Promise<void> {
	await expect(rowFor(page, text)).toHaveAttribute('data-status', status);
}
