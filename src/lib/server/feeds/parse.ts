import { parseFeed, parseOpml, type AnyFeed, type Opml } from 'feedsmith';
import { normalizeUrl } from '#lib/url.ts';

/** One item candidate from any feed format, before it meets the database. */
export type MappedEntry = {
	guid: string | null;
	url: string;
	title: string;
	author: string | null;
	publishedAt: Date | null;
	summaryHtml: string;
};

export type MappedFeed = {
	title: string;
	siteUrl: string | null;
	iconUrl: string | null;
	entries: MappedEntry[];
};

type Link = { href?: string; rel?: string };

function alternate(links: Link[] | undefined): string | null {
	return (
		links?.find((link) => (link.rel ?? 'alternate') === 'alternate' && link.href)?.href ?? null
	);
}

function resolveUrl(raw: string | null | undefined, baseUrl: string): string | null {
	if (!raw?.trim()) return null;
	try {
		const url = new URL(raw.trim(), baseUrl);
		return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
	} catch {
		return null;
	}
}

function toDate(raw: string | null | undefined): Date | null {
	if (!raw) return null;
	const date = new Date(raw.trim());
	return Number.isNaN(date.getTime()) ? null : date;
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

/** Turns a JSON Feed `content_text` value into the paragraph HTML the reader stores. */
export function textToHtml(value: string): string {
	const paragraphs = value
		.split(/\n{2,}/)
		.map((part) => part.trim())
		.filter(Boolean)
		.map((part) => `<p>${escapeHtml(part).replace(/\n/g, '<br>')}</p>`);
	return paragraphs.join('');
}

function firstNonEmpty(...values: Array<string | null | undefined>): string | null {
	for (const value of values) {
		if (value?.trim()) return value.trim();
	}
	return null;
}

function normalizeGuid(value: string | null | undefined): string | null {
	const guid = value?.trim();
	return guid ? guid : null;
}

function mapRss(parsed: Extract<AnyFeed, { format: 'rss' }>, feedUrl: string): MappedFeed {
	const feed = parsed.feed;
	const entries: MappedEntry[] = [];

	for (const item of feed.items ?? []) {
		const rawUrl = item.link ?? alternate(item.atom?.links) ?? item.guid?.value;
		const url = resolveUrl(rawUrl, feedUrl);
		if (!url) continue;

		entries.push({
			guid: normalizeGuid(item.guid?.value),
			url,
			title: item.title?.trim() ?? '',
			author: firstNonEmpty(
				item.authors?.[0]?.name,
				item.dc?.creators?.[0],
				item.dcterms?.creators?.[0]
			),
			publishedAt: toDate(
				item.pubDate ??
					item.atom?.published ??
					item.dc?.dates?.[0] ??
					item.dcterms?.issued?.[0] ??
					item.dcterms?.created?.[0]
			),
			summaryHtml: item.content?.encoded ?? item.description ?? ''
		});
	}

	return {
		title: feed.title?.trim() || '',
		siteUrl: resolveUrl(feed.link ?? alternate(feed.atom?.links), feedUrl),
		iconUrl: resolveUrl(feed.image?.url, feedUrl),
		entries
	};
}

function mapAtom(parsed: Extract<AnyFeed, { format: 'atom' }>, feedUrl: string): MappedFeed {
	const feed = parsed.feed;
	const entries: MappedEntry[] = [];

	for (const entry of feed.entries ?? []) {
		const url = resolveUrl(alternate(entry.links) ?? entry.id, feedUrl);
		if (!url) continue;

		entries.push({
			guid: normalizeGuid(entry.id),
			url,
			title: entry.title?.value?.trim() ?? '',
			author: firstNonEmpty(
				entry.authors?.[0]?.name,
				feed.authors?.[0]?.name,
				entry.dc?.creators?.[0],
				entry.dcterms?.creators?.[0]
			),
			publishedAt: toDate(entry.published ?? entry.updated),
			summaryHtml: entry.content?.value ?? entry.summary?.value ?? ''
		});
	}

	return {
		title: feed.title?.value?.trim() || '',
		siteUrl: resolveUrl(alternate(feed.links), feedUrl),
		iconUrl: resolveUrl(feed.icon ?? feed.logo, feedUrl),
		entries
	};
}

function mapRdf(parsed: Extract<AnyFeed, { format: 'rdf' }>, feedUrl: string): MappedFeed {
	const feed = parsed.feed;
	const entries: MappedEntry[] = [];

	for (const item of feed.items ?? []) {
		const url = resolveUrl(item.link ?? item.rdf?.about, feedUrl);
		if (!url) continue;

		entries.push({
			guid: normalizeGuid(item.rdf?.about),
			url,
			title: item.title?.trim() ?? '',
			author: firstNonEmpty(
				item.dc?.creators?.[0],
				item.dcterms?.creators?.[0],
				item.atom?.authors?.[0]?.name
			),
			publishedAt: toDate(
				item.dc?.dates?.[0] ??
					item.dcterms?.issued?.[0] ??
					item.dcterms?.created?.[0] ??
					item.atom?.published
			),
			summaryHtml: item.content?.encoded ?? item.description ?? ''
		});
	}

	return {
		title: feed.title?.trim() || '',
		siteUrl: resolveUrl(feed.link ?? alternate(feed.atom?.links), feedUrl),
		iconUrl: resolveUrl(feed.image?.url, feedUrl),
		entries
	};
}

function mapJson(parsed: Extract<AnyFeed, { format: 'json' }>, feedUrl: string): MappedFeed {
	const feed = parsed.feed;
	const entries: MappedEntry[] = [];

	for (const item of feed.items ?? []) {
		const url = resolveUrl(item.url ?? item.external_url, feedUrl);
		if (!url) continue;

		const summaryHtml = item.content_html
			? item.content_html
			: item.content_text
				? textToHtml(item.content_text)
				: (item.summary ?? '');

		entries.push({
			guid: normalizeGuid(item.id),
			url,
			title: item.title?.trim() ?? '',
			author: firstNonEmpty(item.authors?.[0]?.name, feed.authors?.[0]?.name),
			publishedAt: toDate(item.date_published ?? item.date_modified),
			summaryHtml
		});
	}

	return {
		title: feed.title?.trim() || '',
		siteUrl: resolveUrl(feed.home_page_url, feedUrl),
		iconUrl: resolveUrl(feed.favicon ?? feed.icon, feedUrl),
		entries
	};
}

/**
 * Parses a feed document, returning null when it is not RSS, Atom, RDF or JSON Feed. `maxItems`
 * bounds both CPU and the archive imported on the first polls.
 */
export function parseFeedDocument(text: string, maxItems?: number): AnyFeed | null {
	try {
		return parseFeed(text, maxItems === undefined ? undefined : { maxItems });
	} catch {
		return null;
	}
}

/** Maps feedsmith's format-specific shapes onto one entry shape. Pure; no I/O. */
export function mapFeed(parsed: AnyFeed, feedUrl: string): MappedFeed {
	switch (parsed.format) {
		case 'rss':
			return mapRss(parsed, feedUrl);
		case 'atom':
			return mapAtom(parsed, feedUrl);
		case 'rdf':
			return mapRdf(parsed, feedUrl);
		case 'json':
			return mapJson(parsed, feedUrl);
	}
}

/**
 * Orders entries newest-first by publication date, keeping document order for undated items, and
 * keeps only the latest `limit`. Feeds are usually already in this order, but not always.
 */
export function latestEntries(entries: MappedEntry[], limit = 10): MappedEntry[] {
	return entries
		.map((entry, index) => ({ entry, index }))
		.sort((a, b) => {
			const left = a.entry.publishedAt?.getTime();
			const right = b.entry.publishedAt?.getTime();
			if (left === undefined && right === undefined) return a.index - b.index;
			if (left === undefined) return 1;
			if (right === undefined) return -1;
			return right - left || a.index - b.index;
		})
		.slice(0, limit)
		.map(({ entry }) => entry);
}

/**
 * Removes duplicates within one document: GUID first, normalized link otherwise. Entries with
 * neither are skipped, and an entry whose link repeats an earlier one collapses even when its GUID
 * differs.
 */
export function dedupeEntries(entries: MappedEntry[]): MappedEntry[] {
	const seenGuids = new Set<string>();
	const seenUrls = new Set<string>();
	const kept: MappedEntry[] = [];

	for (const entry of entries) {
		let normalized: string | null;
		try {
			normalized = normalizeUrl(entry.url);
		} catch {
			normalized = null;
		}

		if (!entry.guid && !normalized) continue;
		if (entry.guid && seenGuids.has(entry.guid)) continue;
		if (normalized && seenUrls.has(normalized)) continue;

		if (entry.guid) seenGuids.add(entry.guid);
		if (normalized) seenUrls.add(normalized);
		kept.push(entry);
	}

	return kept;
}

type Outline = Opml.Outline<string>;

function flattenOutlines(outlines: Outline[] | undefined, out: Outline[] = []): Outline[] {
	for (const outline of outlines ?? []) {
		out.push(outline);
		flattenOutlines(outline.outlines, out);
	}
	return out;
}

export type OpmlFeed = { url: string; title: string | null };

/** Reads every `xmlUrl` outline from an OPML document, deduplicated and normalized. */
export function mapOpml(xml: string): OpmlFeed[] {
	let parsed;
	try {
		parsed = parseOpml(xml);
	} catch {
		return [];
	}

	const seen = new Set<string>();
	const feeds: OpmlFeed[] = [];
	for (const outline of flattenOutlines(parsed.body?.outlines)) {
		const raw = outline.xmlUrl?.trim();
		if (!raw) continue;

		let url: string;
		try {
			url = normalizeUrl(raw);
		} catch {
			continue;
		}
		if (seen.has(url)) continue;

		seen.add(url);
		feeds.push({ url, title: outline.title?.trim() || outline.text?.trim() || null });
	}

	return feeds;
}
