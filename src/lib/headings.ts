export type Heading = { id: string; text: string; level: 2 | 3 };

function plainText(html: string): string {
	return html
		.replace(/<[^>]*>/g, ' ')
		.replace(/&amp;/g, '&')
		.replace(/&lt;/g, '<')
		.replace(/&gt;/g, '>')
		.replace(/&quot;/g, '"')
		.replace(/&#39;|&apos;/g, "'")
		.replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
		.replace(/\s+/g, ' ')
		.trim();
}

/** Reads the ids the extractor put on h2/h3 so the reader can build a Contents tab. */
export function headingsFromHtml(html: string): Heading[] {
	const headings: Heading[] = [];
	const pattern = /<h([23])\b([^>]*)>([\s\S]*?)<\/h\1>/gi;

	for (const match of html.matchAll(pattern)) {
		const idMatch = /\bid\s*=\s*(?:"([^"]*)"|'([^']*)')/i.exec(match[2]);
		const id = idMatch?.[1] ?? idMatch?.[2];
		const text = plainText(match[3]);
		if (!id || !text) continue;
		headings.push({ id, text, level: match[1] === '2' ? 2 : 3 });
	}

	return headings;
}
