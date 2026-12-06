import { expect, test, type Page } from '@playwright/test';
import { rowFor, saveViaApi, signInAsOwner, waitForHydration } from './helpers.ts';
import { FIXTURE_ORIGIN } from './ports.ts';

test.describe.configure({ mode: 'serial' });

async function saveAndWait(page: Page, path: string, title: string): Promise<string> {
	const id = await saveViaApi(page, `${FIXTURE_ORIGIN}${path}`);
	await page.goto('/');
	await expect(rowFor(page, title)).toHaveAttribute('data-status', 'ok', { timeout: 30_000 });
	return id;
}

async function openSearch(page: Page): Promise<void> {
	await page.goto('/');
	await waitForHydration(page);
	await page.keyboard.press('/');
	await expect(page).toHaveURL(/\/search$/);
	await expect(page.getByTestId('search-input')).toBeFocused();
	await expect(page.getByRole('heading', { name: 'Search' })).toBeVisible();
}

async function searchFor(page: Page, text: string): Promise<void> {
	await page.getByTestId('search-input').fill(text);
	await expect(page).toHaveURL((url) => url.searchParams.get('q') === text);
}

function results(page: Page) {
	return page.getByTestId('search-results').getByTestId('inbox-row');
}

test.beforeEach(async ({ page }) => {
	await signInAsOwner(page);
});

test('the / shortcut focuses a search box and a body word finds its article with a highlight', async ({
	page
}) => {
	await saveAndWait(page, '/search/alpha', 'Search Alpha');
	await saveAndWait(page, '/search/beta', 'Search Beta');

	await openSearch(page);
	await searchFor(page, 'quokka');

	await expect(results(page)).toHaveCount(1);
	const row = results(page).first();
	await expect(row).toContainText('Search Alpha');
	await expect(row).toContainText('Fixture Journal');
	await expect(row.getByTestId('search-snippet')).toBeHidden();
	await expect(row.getByTestId('search-snippet').locator('mark')).toHaveText(/quokka/i);

	await page.reload();
	await expect(page).toHaveURL((url) => url.searchParams.get('q') === 'quokka');
	await expect(results(page).first()).toContainText('Search Alpha');
});

test('quoted phrases match only the exact phrase, and title matches rank first', async ({
	page
}) => {
	await saveAndWait(page, '/search/phrase', 'The Phrase Piece');
	await saveAndWait(page, '/search/decoy', 'Scattered Crimson');

	await openSearch(page);
	await searchFor(page, '"crimson ledger"');

	await expect(results(page)).toHaveCount(1);
	await expect(results(page).first()).toContainText('The Phrase Piece');

	await searchFor(page, 'crimson');
	await expect(results(page).first()).toContainText('Scattered Crimson');
	await expect(results(page).nth(1)).toContainText('The Phrase Piece');
});

test('done and snoozed items are found and show their state', async ({ page }) => {
	const gamma = await saveAndWait(page, '/search/gamma', 'Search Gamma');
	const delta = await saveAndWait(page, '/search/delta', 'Search Delta');

	const done = await page.request.post('/api/triage', {
		data: { action: 'done', ids: [gamma] }
	});
	expect(done.ok()).toBe(true);

	const until = new Date(Date.now() + 86_400_000).toISOString();
	const snoozed = await page.request.post('/api/triage', {
		data: { action: 'snooze', ids: [delta], until }
	});
	expect(snoozed.ok()).toBe(true);

	await openSearch(page);
	await searchFor(page, 'narwhal');

	const doneRow = results(page).first();
	await expect(doneRow).toContainText('Search Gamma');
	await expect(doneRow).toHaveAttribute('data-state', 'done');
	await expect(doneRow.getByTestId('row-state')).toHaveText('Done');

	await searchFor(page, 'axolotl');
	const snoozedRow = results(page).first();
	await expect(snoozedRow).toContainText('Search Delta');
	await expect(snoozedRow).toHaveAttribute('data-state', 'snoozed');
	await expect(snoozedRow.getByTestId('row-state')).toHaveText('Snoozed');

	// Later specs advance the clock past tomorrow; leave nothing snoozed that would wake then.
	const cleanup = await page.request.post('/api/triage', {
		data: { action: 'done', ids: [delta] }
	});
	expect(cleanup.ok()).toBe(true);
});

test('accents and unaccented input match each other', async ({ page }) => {
	await saveAndWait(page, '/search/accent', 'Accent Article');

	await openSearch(page);
	await searchFor(page, 'cafe');

	await expect(results(page).first()).toContainText('Accent Article');
	await expect(results(page).first().locator('mark')).toContainText(/café/i);
});

test('Enter opens the selected result and Esc returns to the search and then the previous view', async ({
	page
}) => {
	await openSearch(page);
	await searchFor(page, 'quokka');

	await expect(results(page).first()).toContainText('Search Alpha');
	await page.getByTestId('search-input').press('Enter');
	await expect(page).toHaveURL(/\/item\//);
	await expect(page.locator('.reader-prose h1')).toHaveText('Search Alpha');

	await page.keyboard.press('Escape');
	await expect(page).toHaveURL(
		(url) => url.pathname === '/search' && url.searchParams.get('q') === 'quokka'
	);
	await expect(results(page).first()).toContainText('Search Alpha');
	await expect(page.locator('button[aria-current="true"]')).toHaveCount(1);

	await expect(page.getByTestId('search-input')).toBeFocused();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/');
});

test('j/k move the selection and triage shortcuts act on the selected result', async ({ page }) => {
	await openSearch(page);
	await searchFor(page, 'crimson');

	await expect(results(page)).toHaveCount(2);
	await expect(results(page).first().locator('button[aria-current="true"]')).toBeVisible();

	// Leave the input so the global list shortcuts apply, as after clicking a result.
	await page.getByRole('heading', { name: 'Search' }).click();
	await page.keyboard.press('j');
	const selected = results(page).nth(1);
	await expect(selected.locator('button[aria-current="true"]')).toBeVisible();
	const selectedId = await selected.getAttribute('data-item-id');

	await page.keyboard.press('e');
	await expect(page.locator(`[data-item-id="${selectedId}"]`)).toHaveAttribute(
		'data-state',
		'done'
	);
	await expect(page.getByText('Moved to Done')).toBeVisible();

	await page.keyboard.press('p');
	await expect(page.locator(`[data-item-id="${selectedId}"]`)).toHaveAttribute(
		'data-pinned',
		'true'
	);

	await page.keyboard.press('b');
	await expect(page.getByRole('menuitem', { name: /Tomorrow/ })).toBeVisible();
});

test('a failed extraction is still findable by title and URL', async ({ page }) => {
	const id = await saveViaApi(page, `${FIXTURE_ORIGIN}/search/vanished`);
	await page.goto('/');
	await expect(page.locator(`[data-item-id="${id}"]`)).toHaveAttribute('data-status', 'failed', {
		timeout: 30_000
	});

	await openSearch(page);
	await searchFor(page, 'extractable');

	const row = results(page).first();
	await expect(row).toContainText('No Extractable Text');
	await expect(row).toContainText(/couldn.t extract/i);
	await expect(row.getByTestId('row-extract-error')).toBeHidden();
	await expect(row).toHaveAttribute('data-status', 'failed');

	await searchFor(page, 'vanished');
	await expect(results(page).first()).toContainText('No Extractable Text');
	await expect(results(page).first().getByTestId('search-snippet').locator('mark')).toContainText(
		/vanished/i
	);
});

test('odd input never errors and shows results or the no-results message', async ({ page }) => {
	await openSearch(page);

	await searchFor(page, '"a:b*');
	await expect(
		page.getByTestId('search-results').or(page.getByTestId('search-empty'))
	).toBeVisible();

	await searchFor(page, '"alpha');
	await expect(results(page).first()).toContainText('Search Alpha');

	await searchFor(page, 'zzzznotfound');
	await expect(page.getByTestId('search-empty')).toContainText('No results for');
});
