import { defineConfig, devices } from '@playwright/test';

const PORT = 4174;
const BASE_URL = `http://localhost:${PORT}`;
const FIXTURE_PORT = 4310;

export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.{ts,js}',
	fullyParallel: false,
	workers: 1,
	timeout: 90_000,
	use: {
		baseURL: BASE_URL,
		trace: 'on-first-retry'
	},
	projects: [
		{
			name: 'chromium',
			use: {
				...devices['Desktop Chrome'],
				timezoneId: 'Europe/Berlin',
				colorScheme: 'light'
			}
		}
	],
	webServer: [
		{
			command: 'node e2e/fixture-server.mjs',
			port: FIXTURE_PORT,
			reuseExistingServer: false,
			timeout: 15_000
		},
		{
			command:
				`FETCH_ALLOW_LOOPBACK=127.0.0.1:${FIXTURE_PORT} ` +
				`ORIGIN=${BASE_URL} DATABASE_URL=.tmp/e2e.db BETTER_AUTH_SECRET=e2e-secret-0123456789abcdef0123456789abcdef ` +
				`npm run build && mkdir -p .tmp && rm -f .tmp/e2e.db* && ` +
				`FETCH_ALLOW_LOOPBACK=127.0.0.1:${FIXTURE_PORT} ` +
				`ORIGIN=${BASE_URL} DATABASE_URL=.tmp/e2e.db BETTER_AUTH_SECRET=e2e-secret-0123456789abcdef0123456789abcdef ` +
				`npm run preview -- --port ${PORT} --host localhost`,
			port: PORT,
			reuseExistingServer: false,
			timeout: 180_000
		}
	]
});
