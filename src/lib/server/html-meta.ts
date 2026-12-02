function decodeAttribute(value: string): string {
	return value
		.replace(/&amp;/g, '&')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>');
}

function attributes(tag: string): Map<string, string> {
	const found = new Map<string, string>();
	const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;

	for (const match of tag.matchAll(pattern)) {
		found.set(match[1].toLowerCase(), decodeAttribute(match[2] ?? match[3] ?? match[4] ?? ''));
	}

	return found;
}

/** Reads the document's `<title>` text, used to label a save before extraction runs. */
export function findPageTitle(html: string): string | null {
	const match = /<title\b[^>]*>([\s\S]*?)<\/title>/i.exec(html);
	if (!match) return null;

	const text = decodeAttribute(match[1].replace(/<[^>]*>/g, ''))
		.replace(/\s+/g, ' ')
		.trim();
	return text || null;
}

/** Reads `<link rel="canonical" href>` from an HTML document, resolved against its URL. */
export function findCanonicalLink(html: string, baseUrl: string): string | null {
	for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
		const attrs = attributes(match[0]);
		const rel = attrs.get('rel')?.toLowerCase().split(/\s+/) ?? [];
		const href = attrs.get('href');
		if (!href || !rel.includes('canonical')) continue;

		try {
			const url = new URL(href, baseUrl);
			if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
		} catch {
			// Ignore a broken canonical link and try the next one.
		}
	}

	return null;
}

const FEED_LINK_TYPES = new Set([
	'application/rss+xml',
	'application/atom+xml',
	'application/rdf+xml',
	'application/feed+json',
	'application/json',
	'text/xml',
	'application/xml'
]);

function resolvedHttpUrl(href: string, baseUrl: string): string | null {
	try {
		const url = new URL(href, baseUrl);
		if (url.protocol === 'http:' || url.protocol === 'https:') return url.href;
	} catch {
		// A broken href is ignored; the next candidate may still work.
	}
	return null;
}

/** Reads `<link rel="alternate">` feed advertisements from an HTML document. */
export function findFeedLinks(
	html: string,
	baseUrl: string
): Array<{ url: string; title: string | null }> {
	const found: Array<{ url: string; title: string | null }> = [];
	const seen = new Set<string>();

	for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
		const attrs = attributes(match[0]);
		const rel = attrs.get('rel')?.toLowerCase().split(/\s+/) ?? [];
		if (!rel.includes('alternate')) continue;

		const type = (attrs.get('type') ?? '').split(';')[0].trim().toLowerCase();
		if (!FEED_LINK_TYPES.has(type)) continue;

		const href = attrs.get('href');
		if (!href) continue;
		const url = resolvedHttpUrl(href, baseUrl);
		if (!url || seen.has(url)) continue;

		seen.add(url);
		found.push({ url, title: attrs.get('title')?.trim() || null });
	}

	return found;
}

/** Reads the best declared icon link (favicon or Apple touch icon) from an HTML document. */
export function findIconLink(html: string, baseUrl: string): string | null {
	let fallback: string | null = null;

	for (const match of html.matchAll(/<link\b[^>]*>/gi)) {
		const attrs = attributes(match[0]);
		const rel = attrs.get('rel')?.toLowerCase().split(/\s+/) ?? [];
		const href = attrs.get('href');
		if (!href) continue;

		let resolved: string | null = null;
		try {
			const url = new URL(href, baseUrl);
			if (url.protocol === 'http:' || url.protocol === 'https:' || url.protocol === 'data:') {
				resolved = url.href;
			}
		} catch {
			continue;
		}
		if (!resolved) continue;

		if (rel.includes('icon')) return resolved;
		if (!fallback && rel.includes('apple-touch-icon')) fallback = resolved;
	}

	return fallback;
}
