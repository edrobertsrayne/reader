const HTTP_PROTOCOLS = new Set(['http:', 'https:']);

/**
 * Resolves the href of a right-clicked link to a URL the reader menu can act on, or null when the
 * link should keep the browser's own menu. Relative hrefs resolve against the article's URL, not the
 * app's origin, so a leftover relative link still points at the source site.
 */
export function menuHref(rawHref: string | null, baseUrl: string): string | null {
	const raw = rawHref?.trim();
	if (!raw || raw.startsWith('#')) return null;

	try {
		const url = new URL(raw, baseUrl);
		return HTTP_PROTOCOLS.has(url.protocol) ? url.href : null;
	} catch {
		return null;
	}
}

/**
 * Returns the anchor a context-menu event happened on, when that anchor is inside `container`.
 * Everything else — plain text, images outside a link, a link in the app chrome — returns null.
 */
export function menuLink(target: EventTarget | null, container: Element): HTMLAnchorElement | null {
	if (!(target instanceof Element)) return null;

	const anchor = target.closest('a[href]');
	if (!(anchor instanceof HTMLAnchorElement)) return null;

	return container.contains(anchor) ? anchor : null;
}
