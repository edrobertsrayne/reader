/** PDFs are often far larger than HTML pages, so they get their own body cap. */
export const PDF_MAX_BYTES = 25 * 1024 * 1024;

const PDF_CONTENT_TYPES = ['application/pdf', 'application/x-pdf'];
const GENERIC_CONTENT_TYPES = ['', 'application/octet-stream', 'binary/octet-stream'];

function baseContentType(contentType: string | null | undefined): string {
	return (contentType ?? '').split(';')[0].trim().toLowerCase();
}

/**
 * Whether a response may be a PDF, judged from its headers before the body is read, so the fetch
 * can apply the PDF size cap. Generic binary types count only when the path ends in `.pdf`.
 */
export function mayBePdf(contentType: string | null | undefined, url: URL): boolean {
	const type = baseContentType(contentType);
	if (PDF_CONTENT_TYPES.includes(type)) return true;
	return GENERIC_CONTENT_TYPES.includes(type) && /\.pdf$/i.test(url.pathname);
}

/**
 * True when the body is a PDF. The `%PDF-` header may sit anywhere in the first kilobyte, which is
 * also how browsers sniff it, so a mislabelled PDF is still recognised.
 */
export function looksLikePdf(
	contentType: string | null | undefined,
	body: Uint8Array | string
): boolean {
	if (PDF_CONTENT_TYPES.includes(baseContentType(contentType))) return true;
	const head =
		typeof body === 'string'
			? body.slice(0, 1024)
			: Buffer.from(body.buffer, body.byteOffset, Math.min(body.byteLength, 1024)).toString(
					'latin1'
				);
	return head.includes('%PDF-');
}

/** The subset of a PDF.js text item that the layout uses. Coordinates have their origin bottom-left. */
export type PdfTextItem = {
	str: string;
	x: number;
	y: number;
	width: number;
	fontSize: number;
	hasEOL: boolean;
};

export type PdfBlock = {
	kind: 'h2' | 'h3' | 'p';
	text: string;
	fontSize: number;
	page: number;
};

export type PdfLayout = {
	blocks: PdfBlock[];
	/** The largest short text on the first page: usually the document's title. */
	titleCandidate: string | null;
};

type Line = {
	text: string;
	fontSize: number;
	x: number;
	right: number;
	y: number;
	page: number;
};

const HEADING_RATIO = 1.15;
const MAJOR_HEADING_RATIO = 1.5;
const MAX_HEADING_LENGTH = 150;
/** A title candidate may be a little smaller than the largest text on the cover. */
const TITLE_SIZE_RATIO = 0.8;

function linesOfPage(items: PdfTextItem[], page: number): Line[] {
	const lines: Line[] = [];
	let current: (Line & { weight: Map<number, number> }) | null = null;

	function flush() {
		if (!current) return;
		// Contents pages pad entries to their page numbers with dot leaders.
		const text = current.text
			.replace(/\s+/g, ' ')
			.replace(/\s*(?:\.\s?){4,}\s*(\d+)?$/, (_, page?: string) => (page ? ` ${page}` : ''))
			.trim();
		if (text) {
			// The line's size is the one most of its characters use, so a footnote marker or a
			// superscript does not shrink a heading.
			let size = current.fontSize;
			let best = -1;
			for (const [candidate, count] of current.weight) {
				if (count > best) {
					best = count;
					size = candidate;
				}
			}
			lines.push({ ...current, text, fontSize: size });
		}
		current = null;
	}

	for (const item of items) {
		if (!item.str) {
			if (item.hasEOL) flush();
			continue;
		}

		const size = Math.round(item.fontSize * 2) / 2;
		if (current && Math.abs(item.y - current.y) > Math.max(current.fontSize, size) * 0.6) {
			flush();
		}

		if (!current) {
			current = {
				text: item.str,
				fontSize: size,
				x: item.x,
				right: item.x + item.width,
				y: item.y,
				page,
				weight: new Map([[size, item.str.length]])
			};
		} else {
			const gap = item.x - current.right;
			const needsSpace =
				!/\s$/.test(current.text) && !/^\s/.test(item.str) && gap > Math.min(size, 12) * 0.15;
			current.text += (needsSpace ? ' ' : '') + item.str;
			current.right = Math.max(current.right, item.x + item.width);
			current.weight.set(size, (current.weight.get(size) ?? 0) + item.str.length);
		}

		if (item.hasEOL) flush();
	}
	flush();

	return lines;
}

const PAGE_NUMBER = /^(?:page\s+)?\d{1,4}(?:\s*(?:of|\/)\s*\d{1,4})?$/i;
const EDGE_LINES = 2;

function repeatKey(text: string): string {
	return text.toLowerCase().replace(/\d+/g, '#').replace(/\s+/g, ' ').trim();
}

/** Drops page numbers, and running headers and footers that repeat at the edges of most pages. */
function dropFurniture(pages: Line[][]): Line[][] {
	const counts = new Map<string, number>();
	for (const lines of pages) {
		const edges = new Set(
			[...lines.slice(0, EDGE_LINES), ...lines.slice(-EDGE_LINES)].map((l) => repeatKey(l.text))
		);
		for (const key of edges) counts.set(key, (counts.get(key) ?? 0) + 1);
	}

	const threshold = Math.max(3, Math.ceil(pages.length * 0.4));
	return pages.map((lines) =>
		lines.filter((line, index) => {
			if (PAGE_NUMBER.test(line.text)) return false;
			const atEdge = index < EDGE_LINES || index >= lines.length - EDGE_LINES;
			return !(atEdge && (counts.get(repeatKey(line.text)) ?? 0) >= threshold);
		})
	);
}

/** The font size that carries the most characters: the body text size. */
function bodySize(lines: Line[]): number {
	const weight = new Map<number, number>();
	for (const line of lines) {
		weight.set(line.fontSize, (weight.get(line.fontSize) ?? 0) + line.text.length);
	}
	let size = 0;
	let best = -1;
	for (const [candidate, count] of weight) {
		if (count > best) {
			best = count;
			size = candidate;
		}
	}
	return size || 10;
}

const SENTENCE_END = /[.!?:;"”’)\]]$/;

function joinLines(previous: string, next: string): string {
	// A word hyphenated across a line break is rejoined; hyphenated compounds keep their hyphen
	// when the next line starts with a capital or a digit.
	if (/\p{L}-$/u.test(previous) && /^\p{Ll}/u.test(next)) return previous.slice(0, -1) + next;
	return `${previous} ${next}`;
}

function startsNewBlock(previous: Line, line: Line, block: { right: number }): boolean {
	const size = Math.max(previous.fontSize, line.fontSize);
	if (Math.abs(line.fontSize - previous.fontSize) > previous.fontSize * 0.12) return true;

	const ended = SENTENCE_END.test(previous.text);
	// A page turn or a jump back up to the next column continues an unfinished sentence.
	if (line.page !== previous.page || line.y >= previous.y) return ended;

	const gap = previous.y - line.y;
	if (gap > size * 1.6) return true;
	if (!ended) return false;
	// Paragraphs without extra spacing still show as an indented first line or a short last line.
	if (line.x - previous.x > size) return true;
	return previous.right < block.right - size * 4;
}

/**
 * Turns positioned PDF text into reading blocks: lines from text runs, paragraphs from line
 * spacing and indentation, and headings from font sizes larger than the body text.
 */
export function layoutPdf(pages: PdfTextItem[][]): PdfLayout {
	const linePages = dropFurniture(pages.map((items, index) => linesOfPage(items, index + 1)));
	const lines = linePages.flat();
	if (lines.length === 0) return { blocks: [], titleCandidate: null };

	const body = bodySize(lines);
	const blocks: PdfBlock[] = [];
	let current: { lines: Line[]; text: string; right: number } | null = null;

	function flush() {
		if (!current) return;
		const first = current.lines[0];
		const text = current.text.trim();
		const ratio = first.fontSize / body;
		// Headings are short and rarely end in a full stop or open with a quotation mark; larger
		// sentences and pull quotes are paragraphs.
		const headingLike =
			text.length <= MAX_HEADING_LENGTH && !/[^.]\.$/.test(text) && !/^["“‘']/.test(text);
		const kind =
			ratio >= HEADING_RATIO && headingLike ? (ratio >= MAJOR_HEADING_RATIO ? 'h2' : 'h3') : 'p';
		if (text) blocks.push({ kind, text, fontSize: first.fontSize, page: first.page });
		current = null;
	}

	for (const line of lines) {
		const previous = current?.lines.at(-1);
		if (current && previous && startsNewBlock(previous, line, current)) flush();

		if (!current) {
			current = { lines: [line], text: line.text, right: line.right };
		} else {
			current.lines.push(line);
			current.text = joinLines(current.text, line.text);
			current.right = Math.max(current.right, line.right);
		}
	}
	flush();

	// The cover's title is the first short text close to the largest size on page 1.
	const cover = blocks.filter(
		(block) => block.page === 1 && block.text.length >= 3 && block.text.length <= MAX_HEADING_LENGTH
	);
	const largest = Math.max(0, ...cover.map((block) => block.fontSize));
	const titleCandidate =
		cover.find((block) => block.fontSize >= largest * TITLE_SIZE_RATIO) ?? null;

	return {
		blocks,
		titleCandidate: titleCandidate && titleCandidate.fontSize > body ? titleCandidate.text : null
	};
}

function escapeHtml(value: string): string {
	return value
		.replace(/&/g, '&amp;')
		.replace(/</g, '&lt;')
		.replace(/>/g, '&gt;')
		.replace(/"/g, '&quot;');
}

export function blocksToHtml(blocks: PdfBlock[]): string {
	return blocks
		.map((block) => `<${block.kind}>${escapeHtml(block.text)}</${block.kind}>`)
		.join('\n');
}

/** Titles some PDF producers write instead of the real one, such as "Microsoft Word - draft.docx". */
export function usablePdfTitle(value: string | null | undefined): string | null {
	const title = value?.replace(/\s+/g, ' ').trim() ?? '';
	if (title.length < 3) return null;
	if (/^(microsoft (word|powerpoint)|untitled)\b/i.test(title)) return null;
	if (/\.(docx?|pptx?|indd|pdf|tex|dvi|qxp)$/i.test(title)) return null;
	return title;
}

/** A readable name from the URL's last path segment, used when the PDF has no better title. */
export function titleFromPdfUrl(url: string): string | null {
	try {
		const segment = new URL(url).pathname.split('/').filter(Boolean).at(-1) ?? '';
		const name = decodeURIComponent(segment)
			.replace(/\.pdf$/i, '')
			.replace(/[-_]+/g, ' ')
			.trim();
		return name || null;
	} catch {
		return null;
	}
}
