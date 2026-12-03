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
