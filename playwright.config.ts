import { defineConfig, devices } from '@playwright/test';
import {
	APP_ORIGIN,
	APP_PORT,
	FETCH_ALLOW_LOOPBACK,
	FIXTURE_PORT,
	INBOUND_EMAIL_DOMAIN,
	INBOUND_EMAIL_SECRET
} from './e2e/ports.ts';

const SERVER_ENV =
	`FETCH_ALLOW_LOOPBACK=${FETCH_ALLOW_LOOPBACK} TEST_CLOCK=1 ORIGIN=${APP_ORIGIN} ` +
	`INBOUND_EMAIL_SECRET=${INBOUND_EMAIL_SECRET} INBOUND_EMAIL_DOMAIN=${INBOUND_EMAIL_DOMAIN} ` +
	`DATABASE_URL=.tmp/e2e.db BETTER_AUTH_SECRET=e2e-secret-0123456789abcdef0123456789abcdef`;

export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.{ts,js}',
	fullyParallel: false,
	workers: 1,
	timeout: 90_000,
	use: {
		baseURL: APP_ORIGIN,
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
			command: `FIXTURE_PORT=${FIXTURE_PORT} node e2e/fixture-server.mjs`,
			port: FIXTURE_PORT,
			reuseExistingServer: false,
			timeout: 15_000
		},
		{
			command:
				`${SERVER_ENV} npm run build && mkdir -p .tmp && rm -f .tmp/e2e.db* && ` +
				`${SERVER_ENV} npm run preview -- --port ${APP_PORT} --host localhost`,
			port: APP_PORT,
			reuseExistingServer: false,
			timeout: 180_000
		}
	]
});
