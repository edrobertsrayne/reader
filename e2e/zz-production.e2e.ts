import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { readdirSync, readFileSync, rmSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { FETCH_ALLOW_LOOPBACK, FIXTURE_ORIGIN, PROD_ORIGIN, PROD_PORT } from './ports.ts';

const DB = '.tmp/prod-e2e.db';

function buildWithoutTestHook(): string {
	const env = { ...process.env };
	delete env.FETCH_ALLOW_LOOPBACK;
	delete env.TEST_CLOCK;

	const result = spawnSync('npm', ['run', 'build'], {
		env,
		encoding: 'utf8',
		timeout: 180_000
	});
	if (result.status !== 0) {
		throw new Error(`production build failed:\n${result.stdout}\n${result.stderr}`);
	}
	return `${result.stdout}${result.stderr}`;
}

function assertHookAbsent(): void {
	for (const entry of readdirSync('build', { recursive: true, withFileTypes: true })) {
		if (!entry.isFile() || entry.name.endsWith('.map')) continue;
		const path = `${entry.parentPath}/${entry.name}`;
		const content = readFileSync(path, 'utf8');
		expect(content, `${path} still contains the loopback allow-list`).not.toContain(
			FETCH_ALLOW_LOOPBACK
		);
		expect(content, `${path} still contains the test clock endpoint`).not.toContain(
			'reader-test-clock-endpoint'
		);
	}
}

async function waitForHealth(): Promise<void> {
	const deadline = Date.now() + 30_000;
	while (Date.now() < deadline) {
		try {
			const response = await fetch(`${PROD_ORIGIN}/healthz`);
			if (response.ok) return;
		} catch {
			// Not listening yet.
		}
		await new Promise((resolve) => setTimeout(resolve, 250));
	}
	throw new Error('production server did not become healthy');
}

test('a production build without FETCH_ALLOW_LOOPBACK refuses loopback fetches', async ({
	browser
}) => {
	buildWithoutTestHook();
	assertHookAbsent();

	rmSync(DB, { force: true });
	rmSync(`${DB}-wal`, { force: true });
	rmSync(`${DB}-shm`, { force: true });

	const env = { ...process.env };
	delete env.FETCH_ALLOW_LOOPBACK;
	delete env.TEST_CLOCK;
	const server = spawn('node', ['build'], {
		env: {
			...env,
			PORT: String(PROD_PORT),
			ORIGIN: PROD_ORIGIN,
			DATABASE_URL: DB,
			BETTER_AUTH_SECRET: 'prod-e2e-secret-0123456789abcdef0123456789abcdef'
		},
		stdio: ['ignore', 'pipe', 'pipe']
	});
	let stderr = '';
	server.stderr.on('data', (chunk: Buffer) => (stderr += chunk.toString()));

	try {
		await waitForHealth();

		const context = await browser.newContext({ baseURL: PROD_ORIGIN });
		const page = await context.newPage();

		await page.goto('/login');
		await page.getByLabel('Name').fill('Owner');
		await page.getByLabel('Email').fill('production@example.com');
		await page.getByLabel('Password').fill('correct-horse-battery');
		await page.getByRole('button', { name: 'Create account' }).click();
		await expect(page).toHaveURL('/');

		await page.getByRole('button', { name: 'Article', exact: true }).click();
		const dialog = page.getByRole('dialog', { name: 'Save article' });
		await dialog.getByLabel('URL').fill(`${FIXTURE_ORIGIN}/article`);
		await dialog.getByRole('button', { name: 'Save article' }).click();

		await expect(dialog.getByRole('alert')).toContainText(/private and local addresses/i);
		await expect(page.getByText('Your inbox is empty.')).toBeVisible();
		await expect(page.getByTestId('inbox-row')).toHaveCount(0);

		const clock = await page.request.post('/api/test/clock', { data: { advanceMs: 1_000 } });
		expect(clock.status()).toBe(404);
		const clockRead = await page.request.get('/api/test/clock');
		expect(clockRead.status()).toBe(404);

		await context.close();
	} catch (error) {
		throw new Error(`${error instanceof Error ? error.message : String(error)}\n${stderr}`, {
			cause: error
		});
	} finally {
		server.kill('SIGTERM');
		await once(server, 'exit').catch(() => undefined);
	}
});
