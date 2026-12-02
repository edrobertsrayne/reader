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

/** Saves an article through the JSON API, bypassing the dialog. Returns its id. */
export async function saveViaApi(page: Page, url: string): Promise<string> {
	const response = await page.request.post('/api/items', { data: { url } });
	expect(response.ok()).toBe(true);
	const body = (await response.json()) as { itemId: string };
	return body.itemId;
}

/** Saves through the API and waits until extraction gives the row its title. */
export async function saveAndWait(page: Page, url: string, title: string): Promise<string> {
	const id = await saveViaApi(page, url);
	await page.goto('/');
	await expect(rowFor(page, title)).toHaveAttribute('data-status', 'ok', { timeout: 30_000 });
	return id;
}

/** Test build only: the server clock's current instant. */
export async function clockNow(page: Page): Promise<Date> {
	const response = await page.request.get('/api/test/clock');
	expect(response.ok()).toBe(true);
	const body = (await response.json()) as { now: string };
	return new Date(body.now);
}

/** Test build only: moves the server clock and runs the jobs that just became due. */
export async function advanceClock(page: Page, ms: number): Promise<void> {
	const response = await page.request.post('/api/test/clock', { data: { advanceMs: ms } });
	expect(response.ok()).toBe(true);

	// One pass drains at most ten jobs. Subscription extraction can fill that queue before a poll
	// or expiry job that is due, so keep nudging the runner while more work is waiting.
	for (let pass = 0; pass < 5; pass++) {
		const drain = await page.request.post('/api/test/clock', { data: { advanceMs: 0 } });
		expect(drain.ok()).toBe(true);
	}
}

/** Test build only: returns the clock to real time. */
export async function resetClock(page: Page): Promise<void> {
	const response = await page.request.post('/api/test/clock', { data: { reset: true } });
	expect(response.ok()).toBe(true);
}
