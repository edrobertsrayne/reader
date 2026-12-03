import { expect, test, type Page } from '@playwright/test';
import {
	openSaveDialog,
	rowFor,
	saveArticle,
	saveDialog,
	signInAsOwner,
	submitSave,
	waitForHydration
} from './helpers.ts';
import { APP_ORIGIN, FIXTURE_ORIGIN, PRIVATE_ORIGIN } from './ports.ts';

test.describe.configure({ mode: 'serial' });

async function ensureExtracted(page: Page, path: string, title: string): Promise<void> {
	await page.goto('/');
	if ((await rowFor(page, title).count()) === 0) {
		await saveArticle(page, `${FIXTURE_ORIGIN}${path}`);
	}
	await expect(rowFor(page, title)).toHaveAttribute('data-status', 'ok', { timeout: 30_000 });
}

async function openTitle(page: Page, title: string): Promise<void> {
	await waitForHydration(page);
	await rowFor(page, title).locator('button').first().click();
	await expect(page).toHaveURL(/\/item\//);
	await expect(page.locator('.reader-prose h1')).toHaveText(title);
}

test.beforeEach(async ({ page }) => {
	await signInAsOwner(page);
});

test('a and the sidebar button open the save dialog', async ({ page }) => {
	await waitForHydration(page);
	await openSaveDialog(page);
	await saveDialog(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(saveDialog(page)).toBeHidden();

	await page.getByRole('button', { name: 'Article', exact: true }).click();
	await expect(saveDialog(page)).toBeVisible();
	await expect(saveDialog(page).getByLabel('URL')).toBeVisible();
});

test('a slow page appears as pending and then becomes extracted', async ({ page }) => {
	await saveArticle(page, `${FIXTURE_ORIGIN}/slow`);

	const row = page.getByTestId('inbox-row').first();
	await expect(row).toHaveAttribute('data-status', 'pending');
	await expect(row).toContainText('Extracting');
	await expect(row).toHaveAttribute('data-status', 'ok', { timeout: 30_000 });
	await expect(row).toContainText('A Slow Article');
});

test('save, read and u returns to the same selected row', async ({ page }) => {
	await ensureExtracted(page, '/article', 'The Quiet Web');
	await openTitle(page, 'The Quiet Web');

	await expect(page.locator('.reader-body')).toContainText('The quiet web is not a place');
	await expect(
		page.getByTestId('info-panel').getByRole('link', { name: /Open original/ })
	).toHaveAttribute('href', `${FIXTURE_ORIGIN}/article`);

	await page.keyboard.press('u');
	await expect(page).toHaveURL(/\?sel=/);
	await expect(rowFor(page, 'The Quiet Web').locator('button[aria-current="true"]')).toBeVisible();
});

test('saving the same URL with tracking parameters does not duplicate it and moves it to the top', async ({
	page
}) => {
	await ensureExtracted(page, '/article', 'The Quiet Web');
	await ensureExtracted(page, '/second', 'A Second Piece');

	await saveArticle(page, `${FIXTURE_ORIGIN}/article?utm_source=newsletter&fbclid=abc`);
	await expect(rowFor(page, 'The Quiet Web')).toHaveCount(1);
	await expect(rowFor(page, 'The Quiet Web')).toHaveAttribute('data-status', 'ok');
	await expect(page.getByTestId('inbox-row').first()).toContainText('The Quiet Web');
});

test('a canonical link merges the two URLs into one item', async ({ page }) => {
	await ensureExtracted(page, '/article', 'The Quiet Web');
	await saveArticle(page, `${FIXTURE_ORIGIN}/canonical`);
	await expect(rowFor(page, 'The Quiet Web')).toHaveCount(1);
	await expect(rowFor(page, 'The Quiet Web')).toHaveAttribute('data-status', 'ok', {
		timeout: 30_000
	});
});

test('saving a feed URL shows the shift+a hint and creates no item', async ({ page }) => {
	const before = await page.getByTestId('inbox-row').count();

	await openSaveDialog(page);
	const error = await submitSave(page, `${FIXTURE_ORIGIN}/feed.xml`);

	expect(error).toMatch(/shift\+a/i);
	await expect(saveDialog(page).getByRole('alert')).toContainText('feed');
	await expect(page.getByTestId('inbox-row')).toHaveCount(before);
});

test('invalid and private addresses are refused', async ({ page }) => {
	await openSaveDialog(page);
	const before = await page.getByTestId('inbox-row').count();

	let error = await submitSave(page, 'not a url at all');
	expect(error).toMatch(/valid http or https/i);

	error = await submitSave(page, `${PRIVATE_ORIGIN}/secret`);
	expect(error).toMatch(/private and local addresses are blocked/i);

	error = await submitSave(page, 'http://169.254.169.254/latest/meta-data');
	expect(error).toMatch(/private and local addresses are blocked/i);

	await expect(page.getByTestId('inbox-row')).toHaveCount(before);
});

test('scripts and forms are stripped and an iframe becomes a link', async ({ page }) => {
	await ensureExtracted(page, '/unsafe', 'A Page Full of Unsafe Things');
	await openTitle(page, 'A Page Full of Unsafe Things');

	await expect(page.locator('.reader-body iframe')).toHaveCount(0);
	await expect(page.locator('.reader-body script')).toHaveCount(0);
	await expect(page.locator('.reader-body form')).toHaveCount(0);
	await expect(page.locator('.reader-body [onclick]')).toHaveCount(0);
	await expect(page.locator('.reader-body a', { hasText: /embed/i })).toHaveAttribute(
		'href',
		`${FIXTURE_ORIGIN}/embed`
	);
	expect(await page.evaluate(() => '__pwned' in window)).toBe(false);
});

test('Aa settings persist across reloads and articles', async ({ page }) => {
	await ensureExtracted(page, '/headings', 'A Long Read With Sections');
	await openTitle(page, 'A Long Read With Sections');

	await page.getByRole('button', { name: 'Typography' }).click();
	await page.getByRole('button', { name: 'Sans', exact: true }).click();
	await page.getByRole('button', { name: 'Larger text' }).click();
	await page.getByRole('button', { name: 'Larger text' }).click();

	const fontSize = () =>
		page
			.locator('.reader-body p')
			.first()
			.evaluate((el) => getComputedStyle(el).fontSize);
	const fontFamily = () =>
		page
			.locator('.reader-body p')
			.first()
			.evaluate((el) => getComputedStyle(el).fontFamily);

	await expect.poll(fontSize).toBe('23px');
	await expect.poll(fontFamily).toContain('Inter');

	await page.reload();
	await expect(page.locator('.reader-prose h1')).toHaveText('A Long Read With Sections');
	await expect.poll(fontSize).toBe('23px');

	await page.getByRole('button', { name: 'Inbox' }).click();
	await openTitle(page, 'A Second Piece');
	await expect.poll(fontSize).toBe('23px');
});

test('the info rail shows contents, jumps to a heading and toggles with ]', async ({ page }) => {
	await ensureExtracted(page, '/headings', 'A Long Read With Sections');
	await openTitle(page, 'A Long Read With Sections');

	const rail = page.locator('aside').last();
	await expect.poll(async () => (await rail.boundingBox())?.width).toBe(280);

	await page.getByRole('tab', { name: 'Contents' }).click();
	await expect(page.getByRole('tab', { name: 'Contents' })).toHaveAttribute(
		'aria-selected',
		'true'
	);

	await page.getByRole('button', { name: 'The second section' }).click();
	await expect
		.poll(() => page.getByTestId('reader-scroll').evaluate((el) => el.scrollTop))
		.toBeGreaterThan(100);

	await page.keyboard.press(']');
	await expect.poll(async () => (await rail.boundingBox())?.width).toBe(0);

	await page.keyboard.press(']');
	await expect.poll(async () => (await rail.boundingBox())?.width).toBe(280);

	const left = page.locator('aside').first();
	await expect.poll(async () => (await left.boundingBox())?.width).toBe(56);
	await page.keyboard.press('[');
	await expect.poll(async () => (await left.boundingBox())?.width).toBe(220);
});

test('reading progress is saved and restored', async ({ page }) => {
	await ensureExtracted(page, '/article', 'The Quiet Web');
	await openTitle(page, 'The Quiet Web');

	const scroller = page.getByTestId('reader-scroll');
	await scroller.evaluate((el) => {
		el.scrollTop = (el.scrollHeight - el.clientHeight) * 0.5;
	});
	await page.waitForTimeout(1_500);
	await page.keyboard.press('u');

	const bar = rowFor(page, 'The Quiet Web').getByTestId('row-progress');
	await expect
		.poll(async () =>
			Number.parseFloat((await bar.getAttribute('style'))?.match(/width:\s*([\d.]+)%/)?.[1] ?? '0')
		)
		.toBeGreaterThan(10);

	await openTitle(page, 'The Quiet Web');
	await expect
		.poll(() => page.getByTestId('reader-scroll').evaluate((el) => el.scrollTop))
		.toBeGreaterThan(100);
});

test('j and k move the selection; o and Enter open it; u returns to it', async ({ page }) => {
	await ensureExtracted(page, '/article', 'The Quiet Web');
	await ensureExtracted(page, '/second', 'A Second Piece');

	await page.goto('/');
	const rows = page.getByTestId('inbox-row');
	await expect(rows.first().locator('button[aria-current="true"]')).toBeVisible();

	await page.keyboard.press('j');
	await expect(rows.nth(1).locator('button[aria-current="true"]')).toBeVisible();

	await page.keyboard.press('k');
	await expect(rows.first().locator('button[aria-current="true"]')).toBeVisible();

	await page.keyboard.press('j');
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(/\/item\//);
	await page.keyboard.press('u');
	await expect(rows.nth(1).locator('button[aria-current="true"]')).toBeVisible();

	await page.keyboard.press('o');
	await expect(page).toHaveURL(/\/item\//);
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL(/\?sel=/);
});

test('opening leaves an item unread; Mark read and shift+u toggle it', async ({ page }) => {
	await ensureExtracted(page, '/second', 'A Second Piece');

	const row = () => rowFor(page, 'A Second Piece');
	const titleWeight = () =>
		row()
			.locator('span.text-md')
			.evaluate((el) => getComputedStyle(el).fontWeight);

	// Other tests in this file may already have opened the article, so start from a known state.
	const id = await row().getAttribute('data-item-id');
	expect(id).toBeTruthy();
	const reset = await page.request.post(`/api/items/${id}`, { data: { action: 'unread' } });
	expect(reset.ok()).toBe(true);
	await page.reload();
	await expect(row()).toHaveAttribute('data-read', 'false');
	await expect.poll(titleWeight).toBe('600');

	// Opening the reader must not send a read/unread action; the title stays bold.
	const readActions: unknown[] = [];
	page.on('request', (request) => {
		if (request.url() !== `${APP_ORIGIN}/api/items/${id}` || request.method() !== 'POST') return;
		const action = (request.postDataJSON() as { action?: string } | null)?.action;
		if (action === 'read' || action === 'unread') readActions.push(action);
	});

	await openTitle(page, 'A Second Piece');
	await page.getByRole('tab', { name: 'Info' }).click();
	await expect(page.getByText('Unread', { exact: true })).toBeVisible();

	await page.getByRole('button', { name: 'Inbox' }).click();
	await expect(row()).toHaveAttribute('data-read', 'false');
	await expect.poll(titleWeight).toBe('600');
	expect(readActions).toEqual([]);

	// The explicit Mark read button is what marks an item read now.
	await openTitle(page, 'A Second Piece');
	await page.getByRole('tab', { name: 'Info' }).click();
	const marked = page.waitForResponse(
		(response) =>
			response.url() === `${APP_ORIGIN}/api/items/${id}` &&
			response.request().method() === 'POST' &&
			(response.request().postDataJSON() as { action?: string } | null)?.action === 'read'
	);
	await page.getByRole('button', { name: 'Mark read' }).click();
	await marked;
	await expect(page.getByText('Read', { exact: true })).toBeVisible();

	await page.getByRole('button', { name: 'Inbox' }).click();
	await expect(row()).toHaveAttribute('data-read', 'true');
	await expect.poll(titleWeight).toBe('400');

	// Shift+U in the reader marks it unread again, so the title goes back to semibold.
	await openTitle(page, 'A Second Piece');
	const saved = page.waitForResponse(
		(response) =>
			response.url() === `${APP_ORIGIN}/api/items/${id}` &&
			response.request().method() === 'POST' &&
			(response.request().postDataJSON() as { action?: string } | null)?.action === 'unread'
	);
	await page.keyboard.press('Shift+u');
	await saved;
	await page.getByRole('tab', { name: 'Info' }).click();
	await expect(page.getByText('Unread', { exact: true })).toBeVisible();

	await page.getByRole('button', { name: 'Inbox' }).click();
	await expect(row()).toHaveAttribute('data-read', 'false');
	await expect.poll(titleWeight).toBe('600');

	// Put it back to read so the serial suite leaves the fixture as it found it.
	await page.request.post(`/api/items/${id}`, { data: { action: 'read' } });
});

test('v opens the original page in a new tab', async ({ page }) => {
	await ensureExtracted(page, '/second', 'A Second Piece');
	await openTitle(page, 'A Second Piece');

	const popup = page.waitForEvent('popup');
	await page.keyboard.press('v');
	const opened = await popup;
	expect(opened.url()).toBe(`${FIXTURE_ORIGIN}/second`);
	await opened.close();
});

test('a failed extraction stays in the inbox with Open original and Try harder', async ({
	page
}) => {
	await saveArticle(page, `${FIXTURE_ORIGIN}/error`);
	await expect(rowFor(page, "couldn't extract")).toHaveAttribute('data-status', 'failed', {
		timeout: 60_000
	});
	await expect(rowFor(page, "couldn't extract")).toContainText("couldn't extract");

	await rowFor(page, "couldn't extract").locator('button').first().click();
	await expect(page.getByText("couldn't extract", { exact: false }).first()).toBeVisible();
	await expect(page.locator('main').getByRole('link', { name: /Open original/ })).toHaveAttribute(
		'href',
		`${FIXTURE_ORIGIN}/error`
	);
	await expect(page.getByRole('button', { name: 'Try harder' })).toBeVisible();
});

test('the CSP allows self scripts, any image origin and no frames', async ({ page }) => {
	const response = await page.goto('/');
	const csp = response?.headers()['content-security-policy'] ?? '';

	expect(csp).toContain("script-src 'self'");
	expect(csp).toContain('img-src * data:');
	expect(csp).toContain("frame-src 'none'");
});

test('the root layout syncs the theme cookie before the first reader page', async ({ page }) => {
	await ensureExtracted(page, '/article', 'The Quiet Web');
	const id = await rowFor(page, 'The Quiet Web').getAttribute('data-item-id');
	expect(id).toBeTruthy();

	await page.request.post('/api/settings', { data: { theme: 'dark' } });
	await page.evaluate(() => {
		document.cookie = 'theme=; path=/; max-age=0';
	});

	await page.goto(`/item/${id}`);
	await expect(page.locator('html')).toHaveClass(/dark/);
	expect(await page.evaluate(() => document.cookie)).toContain('theme=dark');

	await page.request.post('/api/settings', { data: { theme: 'system' } });
	await page.evaluate(() => {
		document.cookie = 'theme=; path=/; max-age=0';
	});
});
