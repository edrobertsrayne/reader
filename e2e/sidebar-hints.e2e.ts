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

test('the mobile navigation drawer shows no keyboard shortcut hints', async ({ page }) => {
	await page.setViewportSize({ width: 500, height: 800 });
	await signInAsOwner(page);

	await page.getByRole('button', { name: 'Open navigation' }).click();
	const drawer = page.getByRole('dialog', { name: 'Navigation' });
	await expect(drawer).toBeVisible();

	await expect(drawer.locator('kbd')).toHaveCount(0);
	for (const hint of HINTS) {
		await expect(drawer).not.toContainText(hint);
	}
	await expect(drawer.getByRole('link', { name: 'Saved', exact: true })).toBeVisible();
});

test('the reader left rail shows no keyboard shortcut hints', async ({ page }) => {
	await signInAsOwner(page);

	const id = await saveViaApi(page, `${FIXTURE_ORIGIN}/article`);
	await page.goto(`/item/${id}`);
	await waitForHydration(page);

	const rail = page.locator('aside').first();
	const width = async () => (await rail.boundingBox())?.width;
	if ((await width()) !== 220) {
		await page.keyboard.press('[');
		await expect.poll(width).toBe(220);
	}

	await expect(rail.locator('kbd')).toHaveCount(0);
	await expect(rail).not.toContainText('collapses this rail');
	await expect(rail.getByRole('link', { name: 'Inbox', exact: true })).toBeVisible();
	await expect(rail.getByRole('link', { name: 'Inbox', exact: true })).toHaveAttribute('href', '/');

	// Regression guard: the right info rail keeps its own [ / ] footer.
	await expect(page.getByTestId('info-panel')).toContainText('this panel');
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
	for (const hint of HINTS) {
		await expect(palette).toContainText(hint);
	}
});
