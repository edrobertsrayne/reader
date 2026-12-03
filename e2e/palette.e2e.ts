import { expect, test } from '@playwright/test';
import { signInAsOwner, waitForHydration } from './helpers.ts';

test.describe.configure({ mode: 'serial' });

test('ctrl+/ opens the palette, filters, and navigates on Enter', async ({ page }) => {
	await signInAsOwner(page);
	await waitForHydration(page);

	await page.keyboard.press('Control+/');
	const palette = page.getByRole('dialog', { name: 'Command palette' });
	await expect(palette).toBeVisible();
	await expect(palette.getByRole('combobox')).toBeFocused();

	await palette.getByRole('combobox').fill('pinned');
	await expect(palette.getByRole('option')).toHaveCount(1);
	await page.keyboard.press('Enter');

	await expect(palette).toBeHidden();
	await expect(page).toHaveURL('/pinned');
});

test('ctrl+/ closes the palette again and Escape dismisses it', async ({ page }) => {
	await signInAsOwner(page);
	await waitForHydration(page);

	const palette = page.getByRole('dialog', { name: 'Command palette' });
	await page.keyboard.press('Control+/');
	await expect(palette).toBeVisible();
	await page.keyboard.press('Control+/');
	await expect(palette).toBeHidden();

	await page.getByRole('button', { name: 'Command palette' }).click();
	await expect(palette).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(palette).toBeHidden();
});

test('ctrl+k no longer opens the palette', async ({ page }) => {
	await signInAsOwner(page);
	await waitForHydration(page);

	await page.keyboard.press('Control+k');
	await expect(page.getByRole('dialog', { name: 'Command palette' })).toBeHidden();
});

test('ctrl+/ does not navigate to search, and plain / still does', async ({ page }) => {
	await signInAsOwner(page);
	await waitForHydration(page);

	const palette = page.getByRole('dialog', { name: 'Command palette' });
	await page.keyboard.press('Control+/');
	await expect(palette).toBeVisible();
	await expect(page).toHaveURL('/');

	await page.keyboard.press('Escape');
	await expect(palette).toBeHidden();

	await page.keyboard.press('/');
	await expect(page).toHaveURL(/\/search$/);
});

test('actions run: toggle theme and open the save dialog', async ({ page }) => {
	await signInAsOwner(page);
	await waitForHydration(page);
	const html = page.locator('html');
	const palette = page.getByRole('dialog', { name: 'Command palette' });

	await expect(html).not.toHaveClass(/dark/);
	await page.keyboard.press('Control+/');
	await palette.getByRole('combobox').fill('theme');
	await page.keyboard.press('Enter');
	await expect(html).toHaveClass(/dark/);

	await page.keyboard.press('Control+/');
	await palette.getByRole('combobox').fill('save an article');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('dialog', { name: 'Save article' })).toBeVisible();
	await page.keyboard.press('Escape');

	// Put the theme back: it is saved server-side and later specs share the database.
	await page.keyboard.press('Control+/');
	await palette.getByRole('combobox').fill('theme');
	await page.keyboard.press('Enter');
	await expect(html).not.toHaveClass(/dark/);
	await expect
		.poll(
			async () =>
				((await (await page.request.get('/api/settings')).json()) as { theme: string }).theme
		)
		.toBe('light');
});

test('palette shortcut does not leak letters: typing "t" in the input keeps the theme', async ({
	page
}) => {
	await signInAsOwner(page);
	await waitForHydration(page);
	await expect(page.locator('html')).not.toHaveClass(/dark/);

	await page.keyboard.press('Control+/');
	const input = page.getByRole('dialog', { name: 'Command palette' }).getByRole('combobox');
	await input.press('t');
	await expect(input).toHaveValue('t');
	await expect(page.locator('html')).not.toHaveClass(/dark/);
});
