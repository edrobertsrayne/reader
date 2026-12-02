/** Ports shared by the Playwright config, the specs and the fixture server. */

function port(name: string, fallback: number): number {
	const raw = process.env[name];
	if (raw === undefined || raw === '') return fallback;
	const value = Number(raw);
	if (!Number.isInteger(value) || value < 1 || value > 65_535) {
		throw new Error(`${name} must be a TCP port, got ${JSON.stringify(raw)}`);
	}
	return value;
}

/** The preview server the specs talk to. */
export const APP_PORT = port('E2E_PORT', 4174);

/** The local fixture HTTP server; `fixture-server.mjs` reads the same variable. */
export const FIXTURE_PORT = port('FIXTURE_PORT', 4310);

/** The production spec builds and serves its own instance, well clear of the preview server. */
export const PROD_PORT = APP_PORT + 100;

export const APP_ORIGIN = `http://localhost:${APP_PORT}`;
export const PROD_ORIGIN = `http://localhost:${PROD_PORT}`;
export const FIXTURE_ORIGIN = `http://127.0.0.1:${FIXTURE_PORT}`;

/** A loopback address nothing listens on, used by the private-address refusal test. */
export const PRIVATE_ORIGIN = `http://127.0.0.1:${FIXTURE_PORT + 1}`;

/** The only loopback address the app may fetch from under test. */
export const FETCH_ALLOW_LOOPBACK = `127.0.0.1:${FIXTURE_PORT}`;

/** Inbound email under test: the shared secret and the domain shown in Settings. */
export const INBOUND_EMAIL_SECRET = 'e2e-inbound-secret';
export const INBOUND_EMAIL_DOMAIN = 'in.e2e.test';
