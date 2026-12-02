import { createServer } from 'node:http';

const PORT = Number(process.env.FIXTURE_PORT ?? 4310);
const PRIVATE_PORT = PORT + 1;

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

	switch (url.pathname) {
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
