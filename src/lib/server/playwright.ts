import type { Browser, CDPSession } from 'playwright';
import playwrightPackage from 'playwright/package.json' with { type: 'json' };
import { FETCH_MAX_BYTES, USER_AGENT, assertPublicTarget } from './safe-fetch.ts';
import { now } from './clock.ts';

export const PLAYWRIGHT_EXTRACTOR = `playwright@${playwrightPackage.version}`;

const RENDER_TIMEOUT_MS = 15_000;
const NETWORK_IDLE_TIMEOUT_MS = 3_000;
const SETTLE_MS = 250;

/** Resources a renderer needs for JavaScript-rendered articles. Everything else is aborted. */
const ALLOWED_RESOURCE_TYPES: Record<string, true> = {
	Document: true,
	Script: true,
	XHR: true,
	Fetch: true
};

/**
 * A deliberately small tracker list: requests a readable page never needs, and that leak which
 * article is being read. The list is matched against the full hostname and its subdomains.
 */
const TRACKER_HOSTS = [
	'google-analytics.com',
	'googletagmanager.com',
	'googlesyndication.com',
	'doubleclick.net',
	'facebook.net',
	'hotjar.com',
	'hotjar.io',
	'segment.io',
	'mixpanel.com',
	'amplitude.com',
	'fullstory.com',
	'clarity.ms',
	'scorecardresearch.com',
	'quantserve.com',
	'criteo.com',
	'taboola.com',
	'outbrain.com',
	'nr-data.net'
];

export class RenderError extends Error {}

type PlaywrightModule = typeof import('playwright');

let playwrightModule: Promise<PlaywrightModule> | undefined;
let availability: Promise<boolean> | undefined;
let available: boolean | undefined;
let checkedAt = 0;

const AVAILABILITY_RETRY_MS = 30_000;

function loadPlaywright(): Promise<PlaywrightModule> {
	return (playwrightModule ??= import('playwright'));
}

/**
 * Memoised "is a headless Chromium installed" probe. Success is permanent for the process;
 * failure is retried after a short TTL so installing the browser does not require a restart.
 */
export function tryHarderAvailable(): Promise<boolean> {
	if (available === true) return Promise.resolve(true);
	if (available === false && now().getTime() - checkedAt < AVAILABILITY_RETRY_MS) {
		return Promise.resolve(false);
	}
	if (availability) return availability;

	const probe = loadPlaywright()
		.then(({ chromium }) => chromium.launch({ headless: true, timeout: 10_000 }))
		.then(async (browser) => {
			await browser.close();
			return true;
		})
		.catch(() => false)
		.then((result) => {
			available = result;
			checkedAt = now().getTime();
			return result;
		});

	const pending = probe.finally(() => {
		if (availability === pending) availability = undefined;
	});
	availability = pending;
	return pending;
}

function isTrackerHost(hostname: string): boolean {
	const host = hostname.toLowerCase();
	return TRACKER_HOSTS.some((tracker) => host === tracker || host.endsWith(`.${tracker}`));
}

function exceedsSizeLimit(headers: Array<{ name: string; value: string }> | undefined): boolean {
	const header = headers?.find((entry) => entry.name.toLowerCase() === 'content-length');
	if (!header) return false;

	const declared = Number(header.value);
	return Number.isFinite(declared) && declared > FETCH_MAX_BYTES;
}

/**
 * Enforces the app's outbound rules inside Chromium with the CDP Fetch domain. Unlike
 * `context.route`, Fetch pauses every hop of a redirect chain, so a public URL that redirects to a
 * private address is refused before the browser connects. Subresources are limited to scripts and
 * XHR/fetch; images, media, fonts, stylesheets and known trackers are aborted, and responses
 * declaring more than the fetch size cap are refused.
 *
 * The check resolves a hostname just before Chromium connects to it, so the ordinary DNS-rebinding
 * window (a second resolution between check and connect) remains. Redirects, iframes, popups and
 * subresources are covered. Bodies without a `Content-Length` are bounded by the final DOM cap.
 */
async function installNetworkPolicy(
	client: CDPSession,
	state: { tooLarge: boolean }
): Promise<void> {
	await client.send('Page.enable');
	await client.send('Network.enable');
	const { frameTree } = await client.send('Page.getFrameTree');
	const mainFrameId = frameTree.frame.id;
	const hosts = new Map<string, Promise<boolean>>();
	const received = new Map<string, number>();

	// Content-Length is only a hint: chunked responses arrive without one. Count the bytes Chromium
	// actually receives and stop the render once any response passes the fetch cap.
	client.on('Network.dataReceived', (event) => {
		if (state.tooLarge) return;
		const total = (received.get(event.requestId) ?? 0) + event.dataLength;
		received.set(event.requestId, total);
		if (total <= FETCH_MAX_BYTES) return;

		state.tooLarge = true;
		void client.send('Page.stopLoading').catch(() => undefined);
	});

	function hostAllowed(target: URL): Promise<boolean> {
		const key = target.host.toLowerCase();
		let decision = hosts.get(key);
		if (!decision) {
			decision = assertPublicTarget(target).then(
				() => true,
				() => false
			);
			hosts.set(key, decision);
		}
		return decision;
	}

	async function fail(requestId: string): Promise<void> {
		await client
			.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' })
			.catch(() => undefined);
	}

	await client.send('Fetch.enable', {
		patterns: [
			{ urlPattern: '*', requestStage: 'Request' },
			{ urlPattern: '*', requestStage: 'Response' }
		]
	});

	client.on('Fetch.requestPaused', (event) => {
		void (async () => {
			try {
				// A paused response is either a normal response or a network failure. Requests were
				// already checked at the request stage; this stage only guards the size cap.
				if (event.responseStatusCode !== undefined) {
					if (exceedsSizeLimit(event.responseHeaders)) {
						await fail(event.requestId);
						return;
					}
					await client.send('Fetch.continueResponse', { requestId: event.requestId });
					return;
				}
				if (event.responseErrorReason !== undefined) {
					await client.send('Fetch.continueRequest', { requestId: event.requestId });
					return;
				}

				let target: URL;
				try {
					target = new URL(event.request.url);
				} catch {
					await fail(event.requestId);
					return;
				}

				if (target.protocol !== 'http:' && target.protocol !== 'https:') {
					await fail(event.requestId);
					return;
				}
				if (!ALLOWED_RESOURCE_TYPES[event.resourceType]) {
					await fail(event.requestId);
					return;
				}
				// iframes and popups are documents from another frame; only the article document runs.
				if (event.resourceType === 'Document' && event.frameId !== mainFrameId) {
					await fail(event.requestId);
					return;
				}
				if (event.resourceType !== 'Document' && isTrackerHost(target.hostname)) {
					await fail(event.requestId);
					return;
				}
				if (!(await hostAllowed(target))) {
					await fail(event.requestId);
					return;
				}

				await client.send('Fetch.continueRequest', { requestId: event.requestId });
			} catch {
				await fail(event.requestId);
			}
		})();
	});
}

/**
 * Renders a page in headless Chromium and returns its serialized DOM. The page is treated as
 * untrusted: every request (including redirect hops) is address-checked and size-capped, and only
 * the article's own document, scripts and data requests are allowed to run.
 */
export async function renderPage(input: string): Promise<{ html: string; finalUrl: string }> {
	let target: URL;
	try {
		target = new URL(input);
	} catch {
		throw new RenderError('That URL cannot be rendered.');
	}
	await assertPublicTarget(target);

	const { chromium } = await loadPlaywright().catch(() => {
		throw new RenderError('The headless browser is not available.');
	});

	let browser: Browser;
	try {
		browser = await chromium.launch({ headless: true, timeout: RENDER_TIMEOUT_MS });
	} catch {
		throw new RenderError('The headless browser is not available.');
	}

	try {
		const context = await browser.newContext({
			userAgent: USER_AGENT,
			serviceWorkers: 'block',
			viewport: { width: 1280, height: 800 }
		});

		try {
			// WebSockets bypass the CDP Fetch policy. Playwright routes every handshake before it
			// reaches the network; closing it keeps internal addresses unreachable.
			await context.routeWebSocket(/.*/, (socket) =>
				socket.close({ code: 1008, reason: 'Blocked' })
			);
			// Other non-http transports cannot be inspected by the request policy either.
			await context.addInitScript(() => {
				for (const name of ['WebTransport', 'RTCPeerConnection', 'webkitRTCPeerConnection']) {
					Object.defineProperty(globalThis, name, {
						value: undefined,
						configurable: false,
						writable: false
					});
				}
			});

			const page = await context.newPage();
			// A popup is a new target with its own CDP session, outside the Fetch policy above.
			// Rendering never needs one, so close anything the page tries to open.
			context.on('page', (opened) => {
				if (opened !== page) void opened.close();
			});

			const policy = { tooLarge: false };
			const client = await context.newCDPSession(page);
			await installNetworkPolicy(client, policy);

			try {
				await page.goto(target.href, {
					waitUntil: 'domcontentloaded',
					timeout: RENDER_TIMEOUT_MS
				});
			} catch (error) {
				if (policy.tooLarge) throw new RenderError('The rendered page was too large.');
				// Headless Chromium downloads PDFs and other files instead of showing them.
				if (error instanceof Error && error.message.includes('Download is starting')) {
					throw new RenderError('This is a file download, not a page the browser can render.');
				}
				throw new RenderError('The page could not be rendered in time.');
			}

			// A bounded network-idle wait catches the first round of JavaScript rendering. Analytics
			// and long-polling are already gone, so this settles quickly or times out harmlessly.
			// Stopping an oversized response can also abort these waits, so size wins over the error.
			try {
				await page
					.waitForLoadState('networkidle', { timeout: NETWORK_IDLE_TIMEOUT_MS })
					.catch(() => undefined);
				await page.waitForTimeout(SETTLE_MS);
			} catch (error) {
				if (policy.tooLarge) throw new RenderError('The rendered page was too large.');
				throw error;
			}

			if (policy.tooLarge) throw new RenderError('The rendered page was too large.');

			let html: string;
			try {
				html = await page.content();
			} catch (error) {
				if (policy.tooLarge) throw new RenderError('The rendered page was too large.');
				throw error;
			}
			if (Buffer.byteLength(html, 'utf8') > FETCH_MAX_BYTES) {
				throw new RenderError('The rendered page was too large.');
			}

			return { html, finalUrl: page.url() };
		} finally {
			await context.close().catch(() => undefined);
		}
	} finally {
		await browser.close().catch(() => undefined);
	}
}
