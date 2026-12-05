import { expect, test, type Page } from '@playwright/test';
import {
	openSaveDialog,
	rowFor,
	saveArticle,
	saveDialog,
	saveViaApi,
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

test('the properties rail lists contents, jumps to a heading and toggles with ]', async ({
	page
}) => {
	await ensureExtracted(page, '/headings', 'A Long Read With Sections');
	await openTitle(page, 'A Long Read With Sections');

	const rail = page.getByTestId('info-panel');
	await expect.poll(async () => (await rail.boundingBox())?.width).toBe(280);
	await expect(rail.getByText('Contents', { exact: true })).toBeVisible();

	await page.getByRole('button', { name: 'The second section' }).click();
	await expect
		.poll(() => page.getByTestId('reader-scroll').evaluate((el) => el.scrollTop))
		.toBeGreaterThan(100);

	await page.keyboard.press(']');
	await expect.poll(async () => (await rail.boundingBox())?.width).toBe(0);

	await page.keyboard.press(']');
	await expect.poll(async () => (await rail.boundingBox())?.width).toBe(280);
});

test('reading progress is saved and restored', async ({ page }) => {
	await ensureExtracted(page, '/article', 'The Quiet Web');
	await openTitle(page, 'The Quiet Web');

	const scroller = page.getByTestId('reader-scroll');
	// The open transition delays the reader's scroll restore; scrolling before it is ignored, so
	// keep scrolling until the reader has taken the position.
	await expect
		.poll(async () => {
			await scroller.evaluate((el) => {
				el.scrollTop = (el.scrollHeight - el.clientHeight) * 0.5;
			});
			return page
				.getByTestId('reader-progress')
				.first()
				.evaluate((el) => el.style.transform);
		})
		.not.toBe('scaleX(0)');
	await page.waitForTimeout(1_500);
	await page.keyboard.press('u');

	const bar = rowFor(page, 'The Quiet Web').getByTestId('row-progress');
	await expect
		.poll(async () => Number.parseFloat((await bar.getAttribute('data-progress')) ?? '0'))
		.toBeGreaterThan(0.1);

	// The incoming view-transition snapshot must already be at the saved position; otherwise the
	// article visibly flashes its top before the restore runs.
	await page.evaluate(() => {
		const start = document.startViewTransition.bind(document) as (
			callback: ViewTransitionUpdateCallback
		) => ViewTransition;
		document.startViewTransition = (callback: ViewTransitionUpdateCallback) =>
			start(async () => {
				await callback();
				// This is the exact point at which the browser captures the incoming page. Nested
				// scrollers read as zero here, so the reader's snapshot carries an equivalent offset.
				const article = document.querySelector('.reader-prose');
				document.documentElement.dataset.restoredAtTransition = article
					? (article as HTMLElement).style.transform
					: 'missing';
			});
	});
	await openTitle(page, 'The Quiet Web');
	await expect
		.poll(() => page.getByTestId('reader-scroll').evaluate((el) => el.scrollTop))
		.toBeGreaterThan(100);
	await expect
		.poll(async () => {
			const transform =
				(await page.locator('html').getAttribute('data-restored-at-transition')) ?? '';
			return Math.abs(Number.parseFloat(transform.replace('translateY(', '')) || 0);
		})
		.toBeGreaterThan(100);
});

type ProgressPost = { itemId: string; progress: number };

/** Records the progress saves the page makes, so a test can say which article they went to. */
function recordProgress(page: Page): ProgressPost[] {
	const seen: ProgressPost[] = [];
	page.on('request', (request) => {
		if (request.method() !== 'POST') return;
		const url = new URL(request.url());
		if (!url.pathname.startsWith('/api/items/')) return;
		const body = request.postDataJSON() as { action?: string; progress?: number } | null;
		if (body?.action !== 'progress' || typeof body.progress !== 'number') return;
		seen.push({ itemId: url.pathname.split('/').pop() ?? '', progress: body.progress });
	});
	return seen;
}

/** The scroller's position as a 0..1 fraction, the same scale as the stored progress. */
function position(page: Page): Promise<number> {
	return page.getByTestId('reader-scroll').evaluate((el) => {
		const max = el.scrollHeight - el.clientHeight;
		return max > 0 ? el.scrollTop / max : 0;
	});
}

async function scrollTo(page: Page, fraction: number): Promise<void> {
	await page.getByTestId('reader-scroll').evaluate((el, value) => {
		el.scrollTop = (el.scrollHeight - el.clientHeight) * value;
	}, fraction);
}

function setProgress(page: Page, id: string, progress: number) {
	return page.request.post(`/api/items/${id}`, { data: { action: 'progress', progress } });
}

/**
 * Puts The Quiet Web first and A Long Read With Sections second in the inbox, sets their stored
 * progress and opens the first one. A re-save moves an item to the top, so the order is stable.
 */
async function advanceSetup(page: Page, nextProgress: number) {
	await ensureExtracted(page, '/headings', 'A Long Read With Sections');
	await ensureExtracted(page, '/article', 'The Quiet Web');

	const nextId = await saveViaApi(page, `${FIXTURE_ORIGIN}/headings`);
	// The inbox orders by enteredInboxAt, so make sure the two saves do not share a millisecond.
	await page.waitForTimeout(20);
	const prevId = await saveViaApi(page, `${FIXTURE_ORIGIN}/article`);

	expect((await setProgress(page, prevId, 0)).ok()).toBe(true);
	expect((await setProgress(page, nextId, nextProgress)).ok()).toBe(true);

	await page.goto(`/item/${prevId}`);
	await waitForHydration(page);
	await expect(page.locator('.reader-prose h1')).toHaveText('The Quiet Web');

	// The offsets only mean something when both articles are long enough to scroll.
	const max = await page
		.getByTestId('reader-scroll')
		.evaluate((el) => el.scrollHeight - el.clientHeight);
	expect(max).toBeGreaterThan(300);

	return { prevId, nextId };
}

async function advanceCleanup(
	page: Page,
	prevId: string,
	nextId: string,
	nextWasRead = false
): Promise<void> {
	await setProgress(page, prevId, 0);
	await setProgress(page, nextId, 0);
	if (nextWasRead) {
		await page.request.post(`/api/items/${nextId}`, { data: { action: 'unread' } });
	}
	// Put The Quiet Web back in the inbox for the rest of the serial suite.
	await saveViaApi(page, `${FIXTURE_ORIGIN}/article`);
}

test('e opens an unread next article at the top and saves the previous article to itself', async ({
	page
}) => {
	const { prevId, nextId } = await advanceSetup(page, 0);

	await scrollTo(page, 0.6);
	// Let the debounced save go through before the navigation, so only the restore is under test.
	await page.waitForTimeout(1_500);

	const posts = recordProgress(page);
	await page.keyboard.press('e');

	await expect(page).toHaveURL(new RegExp(`/item/${nextId}$`));
	await expect(page.locator('.reader-prose h1')).toHaveText('A Long Read With Sections');
	await expect
		.poll(() =>
			page.getByTestId('reader-scroll').evaluate((el) => el.scrollHeight - el.clientHeight)
		)
		.toBeGreaterThan(300);
	await expect.poll(() => page.getByTestId('reader-scroll').evaluate((el) => el.scrollTop)).toBe(0);
	await expect(page.getByLabel('Reading progress')).toHaveText('0%');

	// Landing on an unread article must not move it or write to it.
	await page.waitForTimeout(1_500);
	expect(await page.getByTestId('reader-scroll').evaluate((el) => el.scrollTop)).toBe(0);
	expect(posts.filter((post) => post.itemId === nextId)).toEqual([]);

	// The article being left keeps its own progress.
	await page.goto(`/item/${prevId}`);
	await expect(page.locator('.reader-prose h1')).toHaveText('The Quiet Web');
	const stored = Number.parseInt(
		(await page.getByLabel('Reading progress').textContent())?.replace('%', '') ?? '0',
		10
	);
	expect(stored).toBeGreaterThanOrEqual(55);
	expect(stored).toBeLessThanOrEqual(65);

	await advanceCleanup(page, prevId, nextId);
});

test('e opens a partly read next article at its saved position; Back restores the previous one', async ({
	page
}) => {
	const { prevId, nextId } = await advanceSetup(page, 0.5);
	expect((await page.request.post(`/api/items/${nextId}`, { data: { action: 'read' } })).ok()).toBe(
		true
	);

	await scrollTo(page, 0.6);
	await page.waitForTimeout(1_500);

	const posts = recordProgress(page);
	await page.keyboard.press('e');

	await expect(page).toHaveURL(new RegExp(`/item/${nextId}$`));
	await expect(page.locator('.reader-prose h1')).toHaveText('A Long Read With Sections');
	await expect.poll(() => position(page)).toBeGreaterThanOrEqual(0.45);
	await expect.poll(() => position(page)).toBeLessThanOrEqual(0.55);
	await expect(page.getByLabel('Reading progress')).toHaveText('50%');

	// The properties rail shows the incoming article's own read state, not the one just marked done.
	await expect(page.getByText('Seen', { exact: true })).toBeVisible();

	await page.waitForTimeout(1_500);
	expect(posts.filter((post) => post.itemId === nextId)).toEqual([]);

	// Back to the previous article restores its own saved position.
	await page.goBack();
	await expect(page.locator('.reader-prose h1')).toHaveText('The Quiet Web');
	await expect.poll(() => position(page)).toBeGreaterThanOrEqual(0.55);
	await expect.poll(() => position(page)).toBeLessThanOrEqual(0.65);

	await advanceCleanup(page, prevId, nextId, true);
});

test('progress pending in the debounce is flushed to the outgoing article on e', async ({
	page
}) => {
	const { prevId, nextId } = await advanceSetup(page, 0);

	const posts = recordProgress(page);
	await scrollTo(page, 0.6);
	await expect(page.getByLabel('Reading progress')).toHaveText('60%');
	// The 800 ms save timer must not have run yet, or the flush is not what is under test.
	expect(posts.filter((post) => post.itemId === nextId)).toEqual([]);

	await page.keyboard.press('e');

	await expect(page).toHaveURL(new RegExp(`/item/${nextId}$`));
	await expect(page.locator('.reader-prose h1')).toHaveText('A Long Read With Sections');
	await expect
		.poll(() => posts.filter((post) => post.itemId === prevId))
		.toEqual([expect.objectContaining({ progress: expect.closeTo(0.6, 1) })]);

	// Nothing of the previous article leaks onto the next one.
	await page.waitForTimeout(1_500);
	expect(posts.filter((post) => post.itemId === nextId)).toEqual([]);

	await page.goto(`/item/${nextId}`);
	await expect(page.getByLabel('Reading progress')).toHaveText('0%');

	await advanceCleanup(page, prevId, nextId);
});

test('pinning does not reset the reading position', async ({ page }) => {
	const { prevId, nextId } = await advanceSetup(page, 0);

	await scrollTo(page, 0.4);
	await page.waitForTimeout(1_000);

	const pin = page.getByTestId('reader-pin');
	await page.keyboard.press('p');
	await expect(pin).toHaveAttribute('aria-pressed', 'true');

	await expect.poll(() => position(page)).toBeGreaterThanOrEqual(0.35);
	await expect.poll(() => position(page)).toBeLessThanOrEqual(0.45);
	await expect(page.getByLabel('Reading progress')).toHaveText('40%');

	await page.keyboard.press('p');
	await expect(pin).toHaveAttribute('aria-pressed', 'false');

	await advanceCleanup(page, prevId, nextId);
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

test('opening leaves an item new; Mark seen and shift+u toggle it', async ({ page }) => {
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
	await expect(page.getByText('New', { exact: true })).toBeVisible();

	await page.getByRole('button', { name: 'Inbox' }).click();
	await expect(row()).toHaveAttribute('data-read', 'false');
	await expect.poll(titleWeight).toBe('600');
	expect(readActions).toEqual([]);

	// The explicit Mark seen button is what marks an item seen now.
	await openTitle(page, 'A Second Piece');
	const marked = page.waitForResponse(
		(response) =>
			response.url() === `${APP_ORIGIN}/api/items/${id}` &&
			response.request().method() === 'POST' &&
			(response.request().postDataJSON() as { action?: string } | null)?.action === 'read'
	);
	await page.getByRole('button', { name: 'Mark seen' }).click();
	await marked;
	await expect(page.getByText('Seen', { exact: true })).toBeVisible();

	await page.getByRole('button', { name: 'Inbox' }).click();
	await expect(row()).toHaveAttribute('data-read', 'true');
	await expect.poll(titleWeight).toBe('400');

	// Shift+U in the reader marks it new again, so the title goes back to semibold.
	await openTitle(page, 'A Second Piece');
	const saved = page.waitForResponse(
		(response) =>
			response.url() === `${APP_ORIGIN}/api/items/${id}` &&
			response.request().method() === 'POST' &&
			(response.request().postDataJSON() as { action?: string } | null)?.action === 'unread'
	);
	await page.keyboard.press('Shift+u');
	await saved;
	await expect(page.getByText('New', { exact: true })).toBeVisible();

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
	await expect(rowFor(page, /couldn.t extract/i)).toHaveAttribute('data-status', 'failed', {
		timeout: 60_000
	});
	await expect(rowFor(page, /couldn.t extract/i)).toContainText(/couldn.t extract/i);

	await rowFor(page, /couldn.t extract/i)
		.locator('button')
		.first()
		.click();
	await expect(page).toHaveURL(/\/item\//);
	await expect(page.getByText("We couldn't extract this article", { exact: true })).toBeVisible();
	await expect(page.locator('main').getByRole('link', { name: /Open original/ })).toHaveAttribute(
		'href',
		`${FIXTURE_ORIGIN}/error`
	);
	await expect(page.getByRole('button', { name: 'Try harder', exact: true })).toBeVisible();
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
