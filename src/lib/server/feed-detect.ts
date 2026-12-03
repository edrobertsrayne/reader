const FEED_CONTENT_TYPES = [
	'application/rss+xml',
	'application/atom+xml',
	'application/rdf+xml',
	'application/feed+json'
];

export function baseContentType(contentType: string | null | undefined): string {
	return (contentType ?? '').split(';')[0].trim().toLowerCase();
}

function xmlRoot(body: string): boolean {
	const start = body
		.replace(/^\uFEFF/, '')
		.replace(/^(?:\s+|<\?xml[^>]*\?>|<!--[\s\S]*?-->|<!DOCTYPE[^>]*>)+/i, '');
	return /^<(rss|feed|rdf:RDF)\b/i.test(start);
}

function jsonFeed(body: string): boolean {
	return /"version"\s*:\s*"https?:\/\/jsonfeed\.org\/version/i.test(body);
}

/** True when the document is an RSS, Atom, RDF or JSON Feed rather than an article. */
export function looksLikeFeed(contentType: string | null | undefined, body: string): boolean {
	const type = baseContentType(contentType);
	if (FEED_CONTENT_TYPES.includes(type)) return true;
	if (type === 'application/json' || type === 'text/json') return jsonFeed(body);
	if (type === 'text/xml' || type === 'application/xml') return xmlRoot(body);

	return xmlRoot(body) || (body.trimStart().startsWith('{') && jsonFeed(body));
}
