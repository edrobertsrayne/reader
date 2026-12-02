import { describe, expect, it } from 'vitest';
import {
	dedupeEntries,
	latestEntries,
	mapFeed,
	mapOpml,
	parseFeedDocument,
	textToHtml
} from './parse.ts';

const RSS = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:content="http://purl.org/rss/1.0/modules/content/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
	<title>Notes from the Quiet Web</title>
	<link>https://example.com/</link>
	<description>A fixture feed</description>
	<atom:link rel="self" href="https://example.com/feed.xml" />
	<image><url>https://example.com/logo.png</url><title>Notes</title><link>https://example.com/</link></image>
	<item>
		<title>Slow reading</title>
		<link>https://example.com/slow-reading?utm_source=rss</link>
		<guid isPermaLink="false">post-1</guid>
		<pubDate>Tue, 01 Dec 2026 09:00:00 GMT</pubDate>
		<dc:creator>Ada Lovelace</dc:creator>
		<content:encoded><![CDATA[<p>Read <strong>slowly</strong>.</p>]]></content:encoded>
	</item>
	<item>
		<title>A second post</title>
		<link>/second</link>
		<description>Plain description</description>
	</item>
</channel>
</rss>`;

const ATOM = `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
	<title type="text">Fixture Atom</title>
	<id>https://example.com/atom</id>
	<updated>2026-12-01T10:00:00Z</updated>
	<author><name>Grace Hopper</name></author>
	<link rel="self" href="https://example.com/atom.xml" />
	<link rel="alternate" href="https://example.com/" />
	<icon>https://example.com/icon.png</icon>
	<entry>
		<title>An Atom Entry</title>
		<id>tag:example.com,2026:1</id>
		<updated>2026-12-01T09:30:00Z</updated>
		<published>2026-12-01T09:00:00Z</published>
		<link rel="alternate" href="/atom-entry" />
		<content type="html">&lt;p&gt;Atom body&lt;/p&gt;</content>
	</entry>
</feed>`;

const RDF = `<?xml version="1.0" encoding="UTF-8"?>
<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#" xmlns="http://purl.org/rss/1.0/" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
	<channel rdf:about="https://example.com/rdf.xml">
		<title>Fixture RDF</title>
		<link>https://example.com/rdf-site</link>
		<description>RDF fixture</description>
	</channel>
	<item rdf:about="https://example.com/rdf-one">
		<title>An RDF Item</title>
		<link>https://example.com/rdf-one</link>
		<dc:date>2026-11-30T08:00:00Z</dc:date>
		<dc:creator>Alan Turing</dc:creator>
		<content:encoded><![CDATA[<p>RDF body</p>]]></content:encoded>
	</item>
</rdf:RDF>`;

const JSON_FEED = `{
	"version": "https://jsonfeed.org/version/1.1",
	"title": "Fixture JSON",
	"home_page_url": "https://example.com/json-site",
	"feed_url": "https://example.com/feed.json",
	"favicon": "https://example.com/json-icon.png",
	"authors": [{ "name": "Katherine Johnson" }],
	"items": [
		{
			"id": "json-1",
			"url": "https://example.com/json-one",
			"title": "A JSON Item",
			"content_html": "<p>JSON body</p>",
			"date_published": "2026-11-29T07:00:00Z"
		},
		{
			"id": "json-2",
			"url": "https://example.com/json-two",
			"title": "Plain text item",
			"content_text": "First line <b>not markup</b>\\n\\nSecond paragraph",
			"date_published": "2026-11-28T07:00:00Z"
		}
	]
}`;

function mapped(xml: string, url: string) {
	const parsed = parseFeedDocument(xml);
	expect(parsed).not.toBeNull();
	if (!parsed) throw new Error('unreachable');
	return mapFeed(parsed, url);
}

describe('mapFeed', () => {
	it('maps RSS items, creators, content and relative links', () => {
		const feed = mapped(RSS, 'https://example.com/feed.xml');
		expect(feed.title).toBe('Notes from the Quiet Web');
		expect(feed.siteUrl).toBe('https://example.com/');
		expect(feed.iconUrl).toBe('https://example.com/logo.png');
		expect(feed.entries).toHaveLength(2);
		expect(feed.entries[0]).toMatchObject({
			guid: 'post-1',
			url: 'https://example.com/slow-reading?utm_source=rss',
			title: 'Slow reading',
			author: 'Ada Lovelace',
			summaryHtml: '<p>Read <strong>slowly</strong>.</p>'
		});
		expect(feed.entries[0].publishedAt?.toISOString()).toBe('2026-12-01T09:00:00.000Z');
		expect(feed.entries[1].url).toBe('https://example.com/second');
		expect(feed.entries[1].guid).toBeNull();
	});

	it('maps Atom entries, feed author fallback and summary', () => {
		const feed = mapped(ATOM, 'https://example.com/atom.xml');
		expect(feed.title).toBe('Fixture Atom');
		expect(feed.siteUrl).toBe('https://example.com/');
		expect(feed.iconUrl).toBe('https://example.com/icon.png');
		expect(feed.entries[0]).toMatchObject({
			guid: 'tag:example.com,2026:1',
			url: 'https://example.com/atom-entry',
			title: 'An Atom Entry',
			author: 'Grace Hopper',
			summaryHtml: '<p>Atom body</p>'
		});
		expect(feed.entries[0].publishedAt?.toISOString()).toBe('2026-12-01T09:00:00.000Z');
	});

	it('maps RDF items with dc fields', () => {
		const feed = mapped(RDF, 'https://example.com/rdf.xml');
		expect(feed.title).toBe('Fixture RDF');
		expect(feed.entries[0]).toMatchObject({
			guid: 'https://example.com/rdf-one',
			url: 'https://example.com/rdf-one',
			title: 'An RDF Item',
			author: 'Alan Turing',
			summaryHtml: '<p>RDF body</p>'
		});
		expect(feed.entries[0].publishedAt?.toISOString()).toBe('2026-11-30T08:00:00.000Z');
	});

	it('maps JSON Feed html and converts content_text safely', () => {
		const feed = mapped(JSON_FEED, 'https://example.com/feed.json');
		expect(feed.title).toBe('Fixture JSON');
		expect(feed.siteUrl).toBe('https://example.com/json-site');
		expect(feed.iconUrl).toBe('https://example.com/json-icon.png');
		expect(feed.entries[0]).toMatchObject({
			guid: 'json-1',
			url: 'https://example.com/json-one',
			author: 'Katherine Johnson',
			summaryHtml: '<p>JSON body</p>'
		});
		expect(feed.entries[1].summaryHtml).toBe(
			'<p>First line &lt;b&gt;not markup&lt;/b&gt;</p><p>Second paragraph</p>'
		);
	});

	it('returns null for HTML and malformed documents', () => {
		expect(parseFeedDocument('<html><body>not a feed</body></html>')).toBeNull();
		expect(parseFeedDocument('<rss><channel></channel></rss>')).toBeNull();
	});
});

describe('dedupeEntries', () => {
	const entry = (guid: string | null, url: string, title: string) => ({
		guid,
		url,
		title,
		author: null,
		publishedAt: null,
		summaryHtml: ''
	});

	it('keeps the first GUID and first normalized link, even when GUIDs differ', () => {
		const kept = dedupeEntries([
			entry('a', 'https://example.com/one?utm_source=x', 'first'),
			entry('a', 'https://example.com/two', 'same guid'),
			entry('b', 'https://example.com/one/', 'same link'),
			entry(null, 'https://example.com/three', 'third')
		]);
		expect(kept.map((item) => item.title)).toEqual(['first', 'third']);
	});

	it('skips entries with no GUID and no usable link', () => {
		const kept = dedupeEntries([
			entry(null, 'not a url', 'broken'),
			entry(null, 'https://example.com/ok', 'good')
		]);
		expect(kept.map((item) => item.title)).toEqual(['good']);
	});
});

describe('latestEntries', () => {
	const entry = (title: string, publishedAt: Date | null) => ({
		guid: title,
		url: `https://example.com/${title}`,
		title,
		author: null,
		publishedAt,
		summaryHtml: ''
	});

	it('sorts dated entries newest first and leaves undated entries in document order last', () => {
		const entries = [
			entry('old', new Date('2026-11-01T00:00:00Z')),
			entry('undated-a', null),
			entry('new', new Date('2026-11-30T00:00:00Z')),
			entry('undated-b', null)
		];
		expect(latestEntries(entries, 3).map((item) => item.title)).toEqual([
			'new',
			'old',
			'undated-a'
		]);
	});

	it('keeps document order when no entry has a date', () => {
		const entries = [entry('a', null), entry('b', null), entry('c', null)];
		expect(latestEntries(entries, 2).map((item) => item.title)).toEqual(['a', 'b']);
	});
});

describe('mapOpml', () => {
	it('flattens nested outlines and deduplicates xmlUrl values', () => {
		const feeds = mapOpml(`<?xml version="1.0"?>
<opml version="2.0">
	<head><title>Subscriptions</title></head>
	<body>
		<outline text="Tech">
			<outline type="rss" text="One" xmlUrl="https://example.com/one.xml" />
			<outline type="rss" title="Nested" xmlUrl="https://example.com/nested.xml?utm_source=opml" />
		</outline>
		<outline type="rss" text="Duplicate" xmlUrl="https://example.com/one.xml" />
		<outline text="Bookmarks" htmlUrl="https://example.com/links" />
	</body>
</opml>`);
		expect(feeds).toEqual([
			{ url: 'https://example.com/one.xml', title: 'One' },
			{ url: 'https://example.com/nested.xml', title: 'Nested' }
		]);
	});
});

describe('textToHtml', () => {
	it('escapes markup characters and keeps paragraphs', () => {
		expect(textToHtml('a < b\n\nc & d')).toBe('<p>a &lt; b</p><p>c &amp; d</p>');
	});
});
