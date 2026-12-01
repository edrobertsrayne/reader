import { defineConfig, devices } from '@playwright/test';

const PORT = 4174;
const BASE_URL = `http://localhost:${PORT}`;

export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.{ts,js}',
	fullyParallel: false,
	workers: 1,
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
	webServer: {
		command:
			`npm run build && mkdir -p .tmp && rm -f .tmp/e2e.db* && ` +
			`ORIGIN=${BASE_URL} DATABASE_URL=.tmp/e2e.db BETTER_AUTH_SECRET=e2e-secret-0123456789abcdef0123456789abcdef npm run preview -- --port ${PORT} --host localhost`,
		port: PORT,
		reuseExistingServer: false,
		timeout: 180_000
	}
});
