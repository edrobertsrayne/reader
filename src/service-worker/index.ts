import { self } from '$app/service-worker';
import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';
import { resolve } from '$app/paths';
import { offlineUrlFor } from '#lib/offline-routes.ts';

/** One cache per deployment, so activating a new build drops the previous shell. */
const CACHE = `shell-${version}`;

/**
 * Build output, static files and prerendered pages only. Authenticated HTML, `/api` responses and
 * auth pages are deliberately absent: the worker never calls `cache.put`, so nothing personal can
 * land in Cache Storage. The one page added at install is `/offline`, which renders no user data.
 * Article data lives in IndexedDB instead.
 */
const ASSETS: string[] = [
	...immutable.map((entry) => resolve(entry.path)),
	...assets.map((entry) => resolve(entry.path)),
	...prerendered.map((entry) => resolve(entry.path))
];

const OFFLINE_PATH = resolve('/offline');

self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const cache = await caches.open(CACHE);
			await cache.addAll(ASSETS);
			// Fetched without cookies on purpose: the cached page must never be an authenticated
			// response, even though the page itself renders no user data.
			await cache.add(new Request(OFFLINE_PATH, { credentials: 'omit' }));
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys()) {
				if (key !== CACHE) await caches.delete(key);
			}
			await self.clients.claim();
		})()
	);
});

self.addEventListener('fetch', (event) => {
	const { request } = event;

	// Mutations and other origins are never touched.
	if (request.method !== 'GET') return;
	const url = new URL(request.url);
	if (url.origin !== self.location.origin) return;

	// The app shell is immutable for this deployment.
	if (ASSETS.includes(url.pathname)) {
		event.respondWith((async () => (await caches.match(url.pathname)) ?? fetch(request))());
		return;
	}

	if (request.mode !== 'navigate') return;

	event.respondWith(
		(async () => {
			try {
				return await fetch(request);
			} catch {
				// The network is gone. Send the reader to the cached offline page.
				if (url.pathname === OFFLINE_PATH) {
					const cached = await caches.match(OFFLINE_PATH);
					if (cached) return cached;
					return new Response('Offline', { status: 503 });
				}

				return Response.redirect(offlineUrlFor(url), 302);
			}
		})()
	);
});
