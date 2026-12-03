import { expect, test, type Page } from '@playwright/test';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct-horse-battery';

async function signIn(page: Page) {
	await page.goto('/login');
	await page.getByLabel('Email').fill(EMAIL);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Sign in' }).click();
	await expect(page).toHaveURL('/');
}

type Settings = { theme: string; timezone: string; sidebarOpen: boolean };

async function settings(page: Page): Promise<Settings> {
	const response = await page.request.get('/api/settings');
	expect(response.ok()).toBe(true);
	return (await response.json()) as Settings;
}

test.describe.configure({ mode: 'serial' });

let requests = 0;

// Better Auth limits sign-in attempts per client IP; keep each test on its own IP.
test.beforeEach(async ({ page }) => {
	requests += 1;
	await page.context().setExtraHTTPHeaders({ 'cf-connecting-ip': `198.51.100.${requests}` });
});

test('healthz is public and / redirects to the login page', async ({ page }) => {
	const health = await page.request.get('/healthz');
	expect(health.status()).toBe(200);
	expect(await health.json()).toEqual({ ok: true });

	await page.goto('/');
	await expect(page).toHaveURL('/login');
	await expect(page).toHaveTitle('Create account · Reader');
	await expect(page.getByRole('heading', { name: 'Create your account' })).toBeVisible();
});

test('first sign-up creates the owner and lands on the empty inbox', async ({ page }) => {
	await page.goto('/login');
	await expect(page.getByRole('button', { name: 'Create account' })).toBeVisible();

	await page.getByLabel('Name').fill('Ed');
	await page.getByLabel('Email').fill(EMAIL);
	await page.getByLabel('Password').fill(PASSWORD);
	await page.getByRole('button', { name: 'Create account' }).click();

	await expect(page).toHaveURL('/');
	await expect(page).toHaveTitle('Inbox · Reader');
	await expect(page.getByText('Your inbox is empty.')).toBeVisible();
	await expect(page.getByRole('link', { name: /Inbox/ })).toBeVisible();
});

test('the bookmarklet page names the app in its title and link', async ({ page }) => {
	await signIn(page);
	await page.goto('/bookmarklet');

	await expect(page).toHaveTitle('Bookmarklet · Reader');
	await expect(page.getByTestId('bookmarklet')).toContainText('Save to Reader');
});

test('a second sign-up through the auth API is refused', async ({ page }) => {
	await page.goto('/login');

	const response = await page.request.post('/api/auth/sign-up/email', {
		headers: { origin: new URL(page.url()).origin },
		data: { name: 'Mallory', email: 'mallory@example.com', password: PASSWORD }
	});

	expect(response.status()).toBe(403);
	expect(await response.json()).toMatchObject({ message: 'Sign-up is closed' });
});

test('the browser timezone is saved at first login', async ({ page }) => {
	await signIn(page);
	await expect.poll(async () => (await settings(page)).timezone).toBe('Europe/Berlin');
});

test('the theme follows the system and t remembers a choice', async ({ page }) => {
	await signIn(page);
	const html = page.locator('html');

	await page.emulateMedia({ colorScheme: 'dark' });
	await page.reload();
	await expect(html).toHaveClass(/dark/);

	await page.emulateMedia({ colorScheme: 'light' });
	await page.reload();
	await expect(html).not.toHaveClass(/dark/);

	await page.keyboard.press('t');
	await expect(html).toHaveClass(/dark/);
	expect(await page.evaluate(() => document.cookie)).toContain('theme=dark');
	await expect.poll(async () => (await settings(page)).theme).toBe('dark');

	await page.reload();
	await expect(html).toHaveClass(/dark/);

	await page.keyboard.press('t');
	await expect(html).not.toHaveClass(/dark/);
	expect(await page.evaluate(() => document.cookie)).toContain('theme=light');
	await expect.poll(async () => (await settings(page)).theme).toBe('light');

	await page.reload();
	await expect(html).not.toHaveClass(/dark/);
});

test('[ collapses the sidebar and the state survives a reload', async ({ page }) => {
	await signIn(page);
	const sidebar = page.locator('aside');
	const width = async () => (await sidebar.boundingBox())?.width;

	await expect.poll(width).toBe(224);

	await page.keyboard.press('[');
	await expect.poll(width).toBe(48);
	await expect.poll(async () => (await settings(page)).sidebarOpen).toBe(false);

	await page.reload();
	await expect.poll(width).toBe(48);

	await page.keyboard.press('[');
	await expect.poll(width).toBe(224);
	await expect.poll(async () => (await settings(page)).sidebarOpen).toBe(true);
});

test('signing out returns to the login page', async ({ page }) => {
	await signIn(page);
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL('/login');
	await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
});

test('the login page offers sign in once the owner exists', async ({ page }) => {
	await page.goto('/login');

	await expect(page.getByRole('heading', { name: 'Welcome back' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Sign in' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Create account' })).toHaveCount(0);
});

test('a wrong password shows an error', async ({ page }) => {
	await page.goto('/login');
	await page.getByLabel('Email').fill(EMAIL);
	await page.getByLabel('Password').fill('not-the-password');
	await page.getByRole('button', { name: 'Sign in' }).click();

	await expect(page.getByRole('alert')).toHaveText('Wrong email or password.');
	await expect(page).toHaveURL('/login');
});

test('signing in returns to the inbox', async ({ page }) => {
	await signIn(page);
	await expect(page.getByText('Your inbox is empty.')).toBeVisible();
});

test('visiting the login page while signed in redirects to the inbox', async ({ page }) => {
	await signIn(page);
	await page.goto('/login');

	await expect(page).toHaveURL('/');
	await expect(page.getByText('Your inbox is empty.')).toBeVisible();
});
