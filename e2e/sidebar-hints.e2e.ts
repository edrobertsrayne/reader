import { expect, test, type Page } from '@playwright/test';
import { saveViaApi, signInAsOwner, waitForHydration } from './helpers.ts';
import { FIXTURE_ORIGIN } from './ports.ts';

const VIEWS = ['Inbox', 'Saved', 'Done', 'Pinned', 'All'];
const HINTS = ['g i', 'g s', 'g d', 'g p', 'g a'];

test.describe.configure({ mode: 'serial' });

/** Other specs share the settings row, so make sure the sidebar is expanded before asserting. */
async function expandSidebar(page: Page): Promise<void> {
	await waitForHydration(page);
	const response = await page.request.get('/api/settings');
	expect(response.ok()).toBe(true);
	const settings = (await response.json()) as { sidebarOpen: boolean };

	if (!settings.sidebarOpen) {
		await page.keyboard.press('[');
		await expect
			.poll(async () => (await page.locator('aside').first().boundingBox())?.width)
			.toBe(224);
	}
}

test('the expanded app sidebar shows no keyboard shortcut hints', async ({ page }) => {
	await signInAsOwner(page);
	await expandSidebar(page);

	const sidebar = page.locator('aside').first();
	await expect(sidebar.locator('kbd')).toHaveCount(0);
	for (const hint of HINTS) {
		await expect(sidebar).not.toContainText(hint);
	}

	for (const view of VIEWS) {
		await expect(sidebar.getByRole('link', { name: view, exact: true })).toBeVisible();
	}
	await expect(sidebar.getByRole('link', { name: 'Saved', exact: true })).toHaveAttribute(
		'href',
		'/saved'
	);
});

test('the phone tab bar shows no keyboard shortcut hints', async ({ page }) => {
	await page.setViewportSize({ width: 500, height: 800 });
	await signInAsOwner(page);

	const tabs = page.getByRole('navigation', { name: 'Main' });
	await expect(tabs).toBeVisible();

	await expect(tabs.locator('kbd')).toHaveCount(0);
	for (const hint of HINTS) {
		await expect(tabs).not.toContainText(hint);
	}
	for (const tab of ['Inbox', 'Saved', 'Search', 'Library']) {
		await expect(tabs.getByRole('link', { name: tab, exact: true })).toBeVisible();
	}
});

test('the reader has no left rail and its properties rail lists its shortcuts', async ({
	page
}) => {
	await signInAsOwner(page);

	const id = await saveViaApi(page, `${FIXTURE_ORIGIN}/article`);
	await page.goto(`/item/${id}`);
	await waitForHydration(page);

	await expect(page.getByRole('navigation', { name: 'Main' })).toHaveCount(0);
	await expect(page.locator('aside')).toHaveCount(1);

	const panel = page.getByTestId('info-panel');
	await expect(panel).toContainText('Info rail');
	await expect(panel).toContainText('Back');
});

test('the views shortcuts still navigate', async ({ page }) => {
	await signInAsOwner(page);
	await page.keyboard.press('g');
	await page.keyboard.press('s');
	await expect(page).toHaveURL('/saved');

	await page.keyboard.press('g');
	await page.keyboard.press('i');
	await expect(page).toHaveURL('/');
});

test('the help dialog and the command palette still list the views shortcuts', async ({ page }) => {
	await signInAsOwner(page);

	await page.keyboard.press('?');
	const help = page.getByRole('dialog', { name: 'Keyboard shortcuts' });
	await expect(help).toBeVisible();
	for (const hint of HINTS) {
		await expect(help).toContainText(hint);
	}
	await page.keyboard.press('Escape');
	await expect(help).toBeHidden();

	await page.keyboard.press('Control+/');
	const palette = page.getByRole('dialog', { name: 'Command palette' });
	await expect(palette).toBeVisible();
	// The palette renders each key of a sequence as its own chip: "g i" reads as "GI".
	for (const hint of HINTS) {
		await expect(palette).toContainText(hint.replace(' ', '').toUpperCase());
	}
});
