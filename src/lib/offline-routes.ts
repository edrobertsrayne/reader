/**
 * Maps a URL to the page the reader can show while offline.
 *
 * This module is imported by the service worker as well as the app, so it must stay free of
 * SvelteKit and browser imports.
 */
export function offlineUrlFor(url: { pathname: string }): string {
	const match = /^\/item\/([^/]+)\/?$/.exec(url.pathname);
	if (match) return `/offline?id=${match[1]}`;

	return '/offline';
}

/** The navigation kinds SvelteKit reports, repeated here to keep this module import-free. */
export type OfflineNavigationKind = 'enter' | 'form' | 'leave' | 'link' | 'goto' | 'popstate';

/**
 * Whether an offline navigation should be replaced by the cached reader. Only same-origin app
 * pages are rerouted: an external link stays with the browser, and a 'leave' navigation
 * (reload, address bar) is left to the browser and the service worker, so the user never sees
 * an unload prompt or loses an external link while offline.
 */
export function shouldRerouteOffline(
	to: { url: URL; type: OfflineNavigationKind },
	origin: string
): boolean {
	if (to.url.origin !== origin) return false;
	if (to.type === 'leave') return false;

	return to.url.pathname !== '/offline';
}
