function parse(input: string): URL | null {
	const trimmed = input.trim();
	if (!trimmed) return null;

	try {
		const url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(trimmed) ? trimmed : `https://${trimmed}`);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
		if (!url.hostname) return null;
		return url;
	} catch {
		return null;
	}
}

function stripTracking(url: URL): void {
	const kept = new URLSearchParams();

	for (const [key, value] of url.searchParams) {
		const lower = key.toLowerCase();
		if (lower.startsWith('utm_') || lower === 'fbclid') continue;
		kept.append(key, value);
	}

	url.search = kept.toString();
}

/** Normalizes an article URL for duplicate detection. Throws on invalid input. */
export function normalizeUrl(input: string): string {
	const url = parse(input);
	if (!url) throw new Error('Enter a valid http or https URL');

	// `URL` lower-cases the scheme and host already; be explicit so the invariant is obvious.
	url.protocol = url.protocol.toLowerCase();
	url.hostname = url.hostname.toLowerCase();
	url.hash = '';
	stripTracking(url);

	if (url.pathname.length > 1) {
		url.pathname = url.pathname.replace(/\/+$/, '');
	}

	return url.href;
}

export function tryNormalizeUrl(input: string): string | null {
	try {
		return normalizeUrl(input);
	} catch {
		return null;
	}
}

/**
 * Decides which URL identifies an article after the fetch: the declared canonical link when it is
 * a usable http(s) URL, otherwise the fetched URL. The result is always normalized.
 */
export function chooseCanonicalUrl(fetchedUrl: string, declaredCanonical?: string | null): string {
	const base = parse(fetchedUrl);

	if (!declaredCanonical?.trim()) {
		return base ? normalizeUrl(base.href) : normalizeUrl(fetchedUrl);
	}

	try {
		const resolved = base
			? new URL(declaredCanonical, base)
			: new URL(declaredCanonical, 'https://invalid.invalid');
		if (resolved.protocol === 'http:' || resolved.protocol === 'https:') {
			return normalizeUrl(resolved.href);
		}
	} catch {
		// Fall through to the fetched URL.
	}

	return base ? normalizeUrl(base.href) : normalizeUrl(fetchedUrl);
}
