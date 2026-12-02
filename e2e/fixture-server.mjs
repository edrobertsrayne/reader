import { createServer } from 'node:http';

const PORT = Number(process.env.FIXTURE_PORT ?? 4310);
const PRIVATE_PORT = PORT + 1;
let privateHits = 0;
let renderPrivateAttempts = 0;
let renderImageHits = 0;
/** @type {Array<{guid: string, title: string, link: string, summary: string}>} */
let rssExtras = [];
let rssEdited = false;
let rssVersion = 0;
let rssRequests = 0;
let etagRequests = 0;
let etagNotModified = 0;
let flakyFail = false;

const IMAGE = `<svg xmlns="http://www.w3.org/2000/svg" width="640" height="360" viewBox="0 0 640 360"><rect width="640" height="360" fill="#3d5a80"/><circle cx="320" cy="180" r="90" fill="#93abc9"/></svg>`;

/**
 * @param {{ title: string, site?: string, author?: string, body: string, head?: string }} options
 */
function page({ title, site = 'Fixture Journal', author = 'Ada Lovelace', body, head = '' }) {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
<meta property="og:site_name" content="${site}">
<meta name="author" content="${author}">
<meta name="description" content="A fixture article used by the reader end-to-end tests.">
${head}
</head>
<body>
<header><nav><a href="/">Fixture Journal</a></nav></header>
<main>
<article>
<h1>${title}</h1>
<p class="byline">By ${author}</p>
${body}
</article>
</main>
<footer>Fixture footer</footer>
</body>
</html>`;
}

const filler = `
<p>The quiet web is not a place so much as a pace. It is the difference between a page that wants your attention and a page that merely has something to say. Reading slowly is a skill, and like any skill it improves with practice and a little bit of room.</p>
<p>A good reading view removes the scaffolding of the site around the words: the navigation, the newsletter prompts, the cookie banners, the recommendation rail that follows you down the page. What remains is the article, set in a typeface that does not fight the text.</p>
<p>We built this fixture to exercise that path end to end. It is deliberately ordinary. There is a title, a byline, a few paragraphs, an image, and nothing that needs a browser extension to understand.</p>
<p>The measure of success is simple: the words survive, the scripts do not, and the shape of the page stays calm.</p>`;

function articleBody(lead = true) {
	return `${lead ? `<figure><img src="/image.svg" alt="A calm blue circle"><figcaption>A calm blue circle.</figcaption></figure>` : ''}${filler}`;
}

/** An otherwise ordinary article carrying one word that appears in no other fixture. */
/** @param {string} marker */
function searchBody(marker) {
	return `<p>This article's private marker is ${marker}. Nothing else in the fixture uses that word.</p>${filler}`;
}

function phraseBody() {
	return `<p>The exact sentence is the crimson ledger stays closed.</p>${filler}`;
}

function decoyBody() {
	return `<p>Crimson is a colour mentioned here on its own.</p>${filler}<p>Later, a ledger appears in a different paragraph entirely.</p>`;
}

function headingsBody() {
	return `
<p>Longer pieces need a map. The contents rail is that map, built from the headings the author actually used, not from guesswork about the page.</p>
<h2 id="fixture-one">The first section</h2>
${filler}
<h2 id="fixture-two">The second section</h2>
${filler}
<h3 id="fixture-two-detail">A detail worth noting</h3>
<p>Smaller headings still belong in the outline. They give the eye somewhere to rest and the reader a way to skip ahead.</p>
<h2 id="fixture-three">The third section</h2>
${filler}
`;
}

function unsafeBody() {
	return `
<p>This page is trying to be difficult. It contains a script, a style block, a form and an iframe, all inside the article body.</p>
<script>window.__pwned = true;</script>
<style>body { outline: 4px solid red; }</style>
<form action="/x"><input name="q" value="test"><button type="submit">Search</button></form>
<iframe src="/embed" title="Embedded thing"></iframe>
<p><a href="/x" onclick="window.__clicked = true">A link with a handler</a></p>
${filler}
`;
}

/**
 * A page with no readable text until JavaScript runs. The ordinary extractor must fail on it;
 * the Playwright renderer fills `#app` and must recover it.
 * @param {string} title
 * @param {string} script
 */
function jsOnlyPage(title, script) {
	return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>${title}</title>
</head>
<body>
<div id="app"></div>
<script>${script}</script>
</body>
</html>`;
}

const renderedArticle = `
<main><article>
<h1>A Rendered Article</h1>
<p>This article only exists after JavaScript runs. The server sends an empty shell, so the ordinary extractor has nothing to read and gives up.</p>
${filler}
</article></main>`;

const privateRequestArticle = `
<main><article>
<h1>A Private Request Article</h1>
<img src="/__render-image.svg" alt="A render-only image" width="64" height="36">
<p>This page tried to reach a private address while it rendered, and the content still arrived afterwards.</p>
${filler}
</article></main>`;

const websocketArticle = `
<main><article>
<h1>A WebSocket Article</h1>
<p>This page tried to open a WebSocket while it rendered, and the article still arrived afterwards.</p>
${filler}
</article></main>`;

const oversizedFetchArticle = `
<main><article>
<h1>An Oversized Fetch Article</h1>
<p>This page downloaded a chunked response larger than the fetch cap while it rendered.</p>
${filler}
</article></main>`;

const feed = `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0">
<channel>
<title>Fixture Feed</title>
<link>http://127.0.0.1:${PORT}/</link>
<description>A feed fixture</description>
<item>
<title>An item from the feed</title>
<link>http://127.0.0.1:${PORT}/article</link>
<guid>fixture-item-1</guid>
<description><![CDATA[<p>Feed item body.</p>]]></description>
</item>
</channel>
</rss>`;

/**
 * @param {import('node:http').ServerResponse} response
 * @param {number} status
 * @param {string} type
 * @param {string} body
 */
function send(response, status, type, body) {
	response.writeHead(status, {
		'content-type': type,
		'cache-control': 'no-store',
		'content-length': Buffer.byteLength(body)
	});
	response.end(body);
}

const BASE = `http://127.0.0.1:${PORT}`;

const BASE_RSS_ITEMS = Array.from({ length: 10 }, (_, index) => ({
	guid: `rss-${index + 1}`,
	title: `Feed Post ${index + 1}`,
	link: `/feed-article/${index + 1}`,
	summary: `<p>Feed summary ${index + 1}</p>`
}));

const BASE_ATOM_ITEMS = Array.from({ length: 2 }, (_, index) => ({
	id: `atom-${index + 1}`,
	title: `Atom Post ${index + 1}`,
	link: `/feed-article/atom-${index + 1}`,
	summary: `<p>Atom summary ${index + 1}</p>`
}));

/**
 * @param {{guid: string, title: string, link: string, summary: string}} item
 */
function rssItem(item) {
	return `<item>
<title>${item.title}</title>
<link>${BASE}${item.link}</link>
<guid>${item.guid}</guid>
<pubDate>Mon, 30 Nov 2026 0${item.guid.length % 9}:00:00 GMT</pubDate>
<description><![CDATA[${item.summary}]]></description>
</item>`;
}

function currentRssItems() {
	const base = BASE_RSS_ITEMS.map((item) =>
		rssEdited && item.guid === 'rss-1' ? { ...item, title: 'Feed Post 1 (edited)' } : item
	);
	return [...rssExtras, ...base];
}

function rssDocument() {
	return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Fixture Feed</title>
<link>${BASE}/feeds/site</link>
<description>A feed fixture</description>
<atom:link rel="self" href="${BASE}/feeds/rss.xml" />
${currentRssItems().map(rssItem).join('\n')}
</channel>
</rss>`;
}

function atomDocument() {
	return `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
<title>Fixture Atom</title>
<id>${BASE}/feeds/atom.xml</id>
<updated>2026-11-30T10:00:00Z</updated>
<link rel="self" href="${BASE}/feeds/atom.xml" />
<link rel="alternate" href="${BASE}/feeds/site-two" />
<icon>${BASE}/feeds/icon.svg</icon>
${BASE_ATOM_ITEMS.map(
	(item) => `<entry>
<title>${item.title}</title>
<id>tag:fixture,2026:${item.id}</id>
<updated>2026-11-30T09:00:00Z</updated>
<link rel="alternate" href="${BASE}${item.link}" />
<content type="html">&lt;p&gt;${item.summary.replace(/<[^>]+>/g, '')}&lt;/p&gt;</content>
</entry>`
).join('\n')}
</feed>`;
}

function jsonDocument() {
	return JSON.stringify({
		version: 'https://jsonfeed.org/version/1.1',
		title: 'Fixture JSON',
		home_page_url: `${BASE}/feeds/site-two`,
		feed_url: `${BASE}/feeds/json.json`,
		favicon: `${BASE}/feeds/icon.svg`,
		items: [1, 2].map((index) => ({
			id: `json-${index}`,
			url: `${BASE}/feed-article/json-${index}`,
			title: `JSON Post ${index}`,
			content_html: `<p>JSON summary ${index}</p>`,
			date_published: `2026-11-30T0${index}:00:00Z`
		}))
	});
}

function flakyDocument() {
	return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>Fixture Flaky</title>
<link>${BASE}/feeds/site-two</link>
<description>Sometimes broken</description>
${[1, 2]
	.map(
		(index) =>
			`<item><title>Flaky Post ${index}</title><link>${BASE}/feed-article/flaky-${index}</link><guid>flaky-${index}</guid><description><![CDATA[<p>Flaky summary</p>]]></description></item>`
	)
	.join('\n')}
</channel></rss>`;
}

function etagDocument() {
	return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0"><channel>
<title>Fixture ETag</title>
<link>${BASE}/feeds/site</link>
<description>Conditional GET fixture</description>
${[1, 2]
	.map(
		(index) =>
			`<item><title>ETag Post ${index}</title><link>${BASE}/feed-article/etag-${index}</link><guid>etag-${index}</guid><description><![CDATA[<p>ETag summary</p>]]></description></item>`
	)
	.join('\n')}
</channel></rss>`;
}

const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64"><rect width="64" height="64" rx="12" fill="#3d5a80"/><circle cx="32" cy="32" r="18" fill="#93abc9"/></svg>`;

/**
 * @param {import('node:http').ServerResponse} response
 * @param {number} status
 * @param {Record<string, string>} headers
 * @param {string} [body]
 */
function sendWithHeaders(response, status, headers, body) {
	response.writeHead(status, headers);
	response.end(body);
}

const TRIAGE_TITLES = [
	'Triage One',
	'Triage Two',
	'Triage Three',
	'Triage Four',
	'Triage Five',
	'Triage Six',
	'Triage Seven',
	'Triage Eight'
];

const server = createServer((request, response) => {
	const url = new URL(request.url ?? '/', `http://127.0.0.1:${PORT}`);

	const triage = url.pathname.match(/^\/triage\/(one|two|three|four|five|six|seven|eight)$/);
	if (triage) {
		const index = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight'].indexOf(
			triage[1]
		);
		return send(
			response,
			200,
			'text/html; charset=utf-8',
			page({ title: TRIAGE_TITLES[index], body: articleBody(false) })
		);
	}

	const feedArticle = url.pathname.match(/^\/feed-article\/([a-z0-9-]+)$/i);
	if (feedArticle) {
		return send(
			response,
			200,
			'text/html; charset=utf-8',
			page({ title: `Feed Article ${feedArticle[1]}`, body: articleBody(false) })
		);
	}

	if (url.pathname.startsWith('/feeds/control/')) {
		const action = url.pathname.slice('/feeds/control/'.length);
		if (action === 'reset') {
			rssExtras = [];
			rssEdited = false;
			rssVersion = 0;
			rssRequests = 0;
			etagRequests = 0;
			etagNotModified = 0;
			flakyFail = false;
			return send(response, 200, 'application/json', JSON.stringify({ ok: true }));
		}
		if (action === 'add') {
			rssVersion += 1;
			rssExtras.unshift({
				guid: `new-${rssVersion}`,
				title: `Feed New Entry ${rssVersion}`,
				link: `/feed-article/new-${rssVersion}`,
				summary: `<p>New feed summary ${rssVersion}</p>`
			});
			return send(response, 200, 'application/json', JSON.stringify({ ok: true }));
		}
		if (action === 'add-canonical-saved') {
			rssVersion += 1;
			rssExtras.unshift({
				guid: `canonical-saved-${rssVersion}`,
				title: 'A Saved Article From The Feed (canonical)',
				link: '/canonical-feed-article?source=rss',
				summary: '<p>This entry points at a page whose canonical is already saved.</p>'
			});
			return send(response, 200, 'application/json', JSON.stringify({ ok: true }));
		}
		if (action === 'add-saved') {
			rssVersion += 1;
			rssExtras.unshift({
				guid: `saved-${rssVersion}`,
				title: 'A Saved Article From The Feed',
				link: '/article',
				summary: '<p>This URL is already saved.</p>'
			});
			return send(response, 200, 'application/json', JSON.stringify({ ok: true }));
		}
		if (action === 'rename') {
			rssVersion += 1;
			rssEdited = true;
			return send(response, 200, 'application/json', JSON.stringify({ ok: true }));
		}
		if (action === 'fail') {
			flakyFail = true;
			return send(response, 200, 'application/json', JSON.stringify({ ok: true }));
		}
		if (action === 'stats') {
			return send(
				response,
				200,
				'application/json',
				JSON.stringify({ rssRequests, etagRequests, etagNotModified, rssVersion })
			);
		}
		return send(response, 404, 'application/json', JSON.stringify({ ok: false }));
	}

	if (url.pathname === '/feeds/site' || url.pathname === '/feeds/site-two') {
		const two = url.pathname === '/feeds/site-two';
		const links = two
			? `<link rel="alternate" type="application/rss+xml" title="Fixture Feed" href="/feeds/rss.xml">
<link rel="alternate" type="application/atom+xml" title="Fixture Atom" href="/feeds/atom.xml">`
			: `<link rel="alternate" type="application/rss+xml" title="Fixture Feed" href="/feeds/rss.xml">`;
		const body = `<!doctype html><html><head><meta charset="utf-8"><title>${two ? 'Two Feeds' : 'Fixture Feed'}</title>
<link rel="icon" type="image/svg+xml" href="/feeds/icon.svg">
${links}</head><body><h1>${two ? 'Two Feeds' : 'Fixture Feed'}</h1></body></html>`;
		return send(response, 200, 'text/html; charset=utf-8', body);
	}

	if (url.pathname === '/feeds/rss.xml') {
		rssRequests += 1;
		const etag = `"rss-${rssVersion}-${rssEdited}"`;
		if (request.headers['if-none-match'] === etag) {
			return sendWithHeaders(response, 304, { etag, 'cache-control': 'no-store' });
		}
		return sendWithHeaders(
			response,
			200,
			{
				'content-type': 'application/rss+xml; charset=utf-8',
				'cache-control': 'no-store',
				etag
			},
			rssDocument()
		);
	}

	if (url.pathname === '/feeds/atom.xml') {
		return sendWithHeaders(
			response,
			200,
			{ 'content-type': 'application/atom+xml; charset=utf-8', 'cache-control': 'no-store' },
			atomDocument()
		);
	}

	if (url.pathname === '/feeds/json.json') {
		return sendWithHeaders(
			response,
			200,
			{ 'content-type': 'application/feed+json; charset=utf-8', 'cache-control': 'no-store' },
			jsonDocument()
		);
	}

	if (url.pathname === '/feeds/etag.xml') {
		etagRequests += 1;
		const etag = '"etag-fixed"';
		if (request.headers['if-none-match'] === etag) {
			etagNotModified += 1;
			return sendWithHeaders(response, 304, { etag, 'cache-control': 'no-store' });
		}
		return sendWithHeaders(
			response,
			200,
			{
				'content-type': 'application/rss+xml; charset=utf-8',
				'cache-control': 'no-store',
				etag
			},
			etagDocument()
		);
	}

	if (url.pathname === '/feeds/flaky.xml') {
		if (flakyFail)
			return send(response, 500, 'text/html; charset=utf-8', '<html><body>Feed down</body></html>');
		return sendWithHeaders(
			response,
			200,
			{ 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'no-store' },
			flakyDocument()
		);
	}

	if (url.pathname === '/feeds/noguid.xml') {
		const items = [1, 2]
			.map(
				(index) =>
					`<item><title>No GUID Post ${index}</title><link>${BASE}/canonical-feed-article?source=noguid-${index}</link><description><![CDATA[<p>No GUID summary ${index}</p>]]></description></item>`
			)
			.join('\n');
		return sendWithHeaders(
			response,
			200,
			{ 'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'no-store' },
			`<?xml version="1.0" encoding="UTF-8"?><rss version="2.0"><channel><title>Fixture No GUID</title><link>${BASE}/feeds/site</link><description>Links only</description>${items}</channel></rss>`
		);
	}

	if (url.pathname === '/feeds/broken.xml') {
		return send(response, 500, 'text/html; charset=utf-8', '<html><body>Feed down</body></html>');
	}

	if (url.pathname === '/feeds/icon.svg') {
		return sendWithHeaders(
			response,
			200,
			{ 'content-type': 'image/svg+xml', 'cache-control': 'no-store' },
			ICON_SVG
		);
	}

	switch (url.pathname) {
		case '/search/alpha':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'Search Alpha', body: searchBody('quokka') })
			);
		case '/search/beta':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'Search Beta', body: searchBody('pangolin') })
			);
		case '/search/phrase':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'The Phrase Piece', body: phraseBody() })
			);
		case '/search/decoy':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'Scattered Crimson', body: decoyBody() })
			);
		case '/search/accent':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({
					title: 'Accent Article',
					body: `<p>A café on the corner, under a naïve sign.</p>${filler}`
				})
			);
		case '/search/gamma':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'Search Gamma', body: searchBody('narwhal') })
			);
		case '/search/delta':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'Search Delta', body: searchBody('axolotl') })
			);
		case '/search/vanished':
			return send(response, 200, 'text/html; charset=utf-8', jsOnlyPage('No Extractable Text', ''));
		case '/triage/refresh':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'Triage Refresh', body: articleBody(false) })
			);
		case '/triage/toast':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'Triage Toast', body: articleBody(false) })
			);
		case '/article':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'The Quiet Web', body: articleBody() })
			);
		case '/bookmarked':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'A Bookmarked Page', body: articleBody(false) })
			);
		case '/bookmarked-login':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'A Bookmarked Login Page', body: articleBody(false) })
			);
		case '/canonical-feed-article':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({
					title: 'A Feed Canonical Article',
					body: articleBody(false),
					head: `<link rel="canonical" href="${BASE}/article">`
				})
			);
		case '/rendered':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				jsOnlyPage(
					'A Rendered Article',
					`setTimeout(() => { document.getElementById('app').innerHTML = ${JSON.stringify(renderedArticle)}; }, 250);`
				)
			);
		case '/render-private':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				jsOnlyPage(
					'A Private Request Article',
					`fetch('/__render-private-attempted').catch(() => {});fetch('/__redirect-private').catch(() => {});fetch('http://127.0.0.1:${PRIVATE_PORT}/secret').catch(() => {});setTimeout(() => { document.getElementById('app').innerHTML = ${JSON.stringify(privateRequestArticle)}; }, 300);`
				)
			);
		case '/render-websocket':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				jsOnlyPage(
					'A WebSocket Article',
					`try { const socket = new WebSocket('ws://127.0.0.1:${PRIVATE_PORT}/ws'); socket.onopen = () => {}; } catch {}setTimeout(() => { document.getElementById('app').innerHTML = ${JSON.stringify(websocketArticle)}; }, 300);`
				)
			);
		case '/render-chunked':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				jsOnlyPage(
					'An Oversized Fetch Article',
					`setTimeout(() => { fetch('/__chunked-large').then((response) => response.arrayBuffer()).catch(() => {}); }, 100);setTimeout(() => { document.getElementById('app').innerHTML = ${JSON.stringify(oversizedFetchArticle)}; }, 1000);`
				)
			);
		case '/__chunked-large': {
			response.writeHead(200, {
				'content-type': 'application/octet-stream',
				'cache-control': 'no-store'
			});
			response.on('error', () => {});
			const chunk = 'x'.repeat(256 * 1024);
			let sent = 0;
			const timer = setInterval(() => {
				if (response.destroyed) {
					clearInterval(timer);
					return;
				}
				response.write(chunk);
				sent += chunk.length;
				if (sent >= 12 * 1024 * 1024) {
					clearInterval(timer);
					response.end();
				}
			}, 5);
			response.on('close', () => clearInterval(timer));
			return;
		}
		case '/__redirect-private':
			response.writeHead(302, { location: `http://127.0.0.1:${PRIVATE_PORT}/redirected` });
			response.end();
			return;
		case '/__render-private-attempted':
			renderPrivateAttempts += 1;
			return send(response, 200, 'text/plain', 'attempted');
		case '/__render-image.svg':
			// Only the headless renderer identifies as reader/0.1; the test browser loading the
			// resulting article must not count as a renderer request.
			if ((request.headers['user-agent'] ?? '').includes('reader/0.1')) renderImageHits += 1;
			return send(response, 200, 'image/svg+xml', IMAGE);
		case '/__private-hits':
			return send(
				response,
				200,
				'application/json',
				JSON.stringify({
					hits: privateHits,
					attempts: renderPrivateAttempts,
					images: renderImageHits
				})
			);
		case '/second':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({
					title: 'A Second Piece',
					author: 'Grace Hopper',
					site: 'Fixture Review',
					body: articleBody(false)
				})
			);
		case '/headings':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'A Long Read With Sections', body: headingsBody() })
			);
		case '/canonical':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({
					title: 'The Quiet Web (mobile)',
					body: articleBody(),
					head: `<link rel="canonical" href="http://127.0.0.1:${PORT}/article">`
				})
			);
		case '/unsafe':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				page({ title: 'A Page Full of Unsafe Things', body: unsafeBody() })
			);
		case '/embed':
			return send(
				response,
				200,
				'text/html; charset=utf-8',
				'<html><body><p>Embedded content</p></body></html>'
			);
		case '/feed.xml':
			return send(response, 200, 'application/rss+xml; charset=utf-8', feed);
		case '/slow':
			setTimeout(() => {
				send(
					response,
					200,
					'text/html; charset=utf-8',
					page({ title: 'A Slow Article', body: articleBody() })
				);
			}, 4_000);
			return;
		case '/error':
			return send(
				response,
				500,
				'text/html; charset=utf-8',
				'<html><body>Server error</body></html>'
			);
		case '/redirect':
			response.writeHead(302, { location: '/article' });
			response.end();
			return;
		case '/redirect-private':
			response.writeHead(302, { location: `http://127.0.0.1:${PRIVATE_PORT}/` });
			response.end();
			return;
		case '/image.svg':
			return send(response, 200, 'image/svg+xml', IMAGE);
		default:
			return send(response, 404, 'text/html; charset=utf-8', '<html><body>Not found</body></html>');
	}
});

server.listen(PORT, '127.0.0.1', () => {
	console.log(`fixture server listening on http://127.0.0.1:${PORT}`);
});

// Stands in for the app's private network. A browser-rendered fixture fetches it; the count lets
// the end-to-end test prove the request never left Chromium. The normal fetch path already
// refuses this origin before connecting, so this listener only sees leaks.
const privateServer = createServer((_request, response) => {
	privateHits += 1;
	response.writeHead(200, { 'content-type': 'text/plain' });
	response.end('private');
});

// A browser WebSocket handshake arrives as an upgrade request; count it as a leak too.
privateServer.on('upgrade', (_request, socket) => {
	privateHits += 1;
	socket.destroy();
});

privateServer.listen(PRIVATE_PORT, '127.0.0.1');
