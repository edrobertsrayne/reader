import { readFileSync } from 'node:fs';
import { expect, test, type Page } from '@playwright/test';
import { advanceClock, rowFor, signInAsOwner, waitForHydration } from './helpers.ts';
import { INBOUND_EMAIL_DOMAIN, INBOUND_EMAIL_SECRET } from './ports.ts';

test.describe.configure({ mode: 'serial' });

const NEWSLETTER = readFileSync(
	new URL('../src/lib/server/email/fixtures/newsletter.eml', import.meta.url),
	'utf8'
);

async function inboundAddress(page: Page): Promise<string> {
	await page.goto('/settings');
	await waitForHydration(page);
	const address = await page.getByTestId('inbound-address').inputValue();
	expect(address).toMatch(
		new RegExp(`^[a-z2-7]{16}@${INBOUND_EMAIL_DOMAIN.replaceAll('.', '\\.')}$`)
	);
	return address;
}

async function post(
	page: Page,
	address: string,
	raw: string,
	secret = INBOUND_EMAIL_SECRET
): Promise<number> {
	const response = await page.request.post('/api/inbound/email', {
		headers: {
			authorization: `Bearer ${secret}`,
			'content-type': 'message/rfc822',
			'x-envelope-to': address,
			'x-envelope-from': 'hello@dispatch.example.org'
		},
		data: Buffer.from(raw)
	});
	return response.status();
}

test.beforeEach(async ({ page }) => {
	await signInAsOwner(page);
});

test('a mailed newsletter lands in the inbox and reads without an original link', async ({
	page
}) => {
	const address = await inboundAddress(page);

	expect(await post(page, address, NEWSLETTER, 'wrong-secret')).toBe(401);
	expect(await post(page, 'zzzzzzzzzzzzzzzz@' + INBOUND_EMAIL_DOMAIN, NEWSLETTER)).toBe(404);
	expect(await post(page, address, NEWSLETTER)).toBe(202);
	// A repeated delivery is acknowledged but must not create a second item.
	expect(await post(page, address, NEWSLETTER)).toBe(202);
	await advanceClock(page, 0);

	await page.goto('/');
	await waitForHydration(page);
	const row = rowFor(page, 'Issue 42: Boring infrastructure');
	await expect(row).toHaveAttribute('data-status', 'ok');
	await expect(
		page.getByTestId('inbox-row').filter({ hasText: 'Boring infrastructure' })
	).toHaveCount(1);
	await expect(row.getByRole('link', { name: 'Open original' })).toHaveCount(0);

	await expect(page.getByRole('region', { name: 'Newsletters' })).toContainText(
		'The Weekly Dispatch'
	);

	await row.locator('button').first().click();
	await expect(page).toHaveURL(/\/item\//);
	await expect(page.locator('.reader-prose h1')).toHaveText('Issue 42: Boring infrastructure');
	await expect(page.locator('.reader-body')).toContainText('Most outages come from novelty');
	await expect(page.locator('.reader-body')).not.toContainText('Preheader teaser');
	await expect(page.getByRole('link', { name: 'Open original' })).toHaveCount(0);
});

test('regenerating the address retires the old one', async ({ page }) => {
	const before = await inboundAddress(page);

	await page.getByRole('button', { name: 'Regenerate' }).click();
	await page.getByRole('dialog').getByRole('button', { name: 'Regenerate' }).click();
	await expect(page.getByRole('dialog')).toBeHidden();
	await expect(page.getByTestId('inbound-address')).not.toHaveValue(before);

	const raw = NEWSLETTER.replace('issue-42@', 'issue-43@');
	expect(await post(page, before, raw)).toBe(404);
	expect(await post(page, await page.getByTestId('inbound-address').inputValue(), raw)).toBe(202);
});
