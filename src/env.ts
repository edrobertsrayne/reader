import { defineEnvVars } from '@sveltejs/kit/env';
import { building } from '$app/env';

// Required when the server starts, optional during `vite build`: the build host (Railpack) has no
// runtime secrets or `/data` volume.
function required(value: string | undefined) {
	if (!value && !building) throw new Error('is required');
	return value ?? '';
}

export const variables = defineEnvVars({
	DATABASE_URL: { description: 'Path to the SQLite database file.', schema: required },
	ORIGIN: {
		description: 'The app origin (base URL), e.g. `http://localhost:5173`.',
		schema: required
	},
	BETTER_AUTH_SECRET: {
		description:
			'Secret used to sign tokens. For production use 32 characters generated with high entropy. See [Better Auth installation](https://www.better-auth.com/docs/installation).',
		schema: required
	},
	/**
	 * Test-only: allow outbound fetches to one loopback `host:port` (the Playwright fixture
	 * server). Static so it is inlined at build time and absent from every production build.
	 */
	FETCH_ALLOW_LOOPBACK: {
		description:
			'Test-only loopback host:port allowed through the safe fetcher. Never set in production.',
		static: true,
		schema: (value) => value ?? ''
	},
	/**
	 * Test-only: enables `/api/test/clock`, which moves the server clock and runs due jobs. Static
	 * so the endpoint body is stripped from every normal build. Set only by the Playwright build.
	 */
	TEST_CLOCK: {
		description: 'Test-only clock control endpoint. Never set in production.',
		static: true,
		schema: (value) => value === '1'
	}
});
