/**
 * Search helpers shared by the server and its tests.
 *
 * `buildMatchQuery` turns arbitrary user input into an FTS5 MATCH expression that cannot throw for
 * syntax reasons: every term is double-quoted, so operators and punctuation are just text. The
 * final term gets a prefix star so results appear while the last word is still being typed.
 * Quoted phrases keep their spaces and stay together.
 */

export const HIGHLIGHT_OPEN = '\u0001';
export const HIGHLIGHT_CLOSE = '\u0002';

type Term = { text: string; quoted: boolean };

function splitTerms(input: string): Term[] {
	const terms: Term[] = [];
	let bare = '';
	let phrase = '';
	let quoted = false;

	function flushBare() {
		const text = bare.trim();
		if (text) terms.push({ text, quoted: false });
		bare = '';
	}

	function flushPhrase() {
		const text = phrase.trim();
		if (text) terms.push({ text, quoted: true });
		phrase = '';
	}

	for (const char of input) {
		if (char === '"') {
			if (quoted) {
				flushPhrase();
				quoted = false;
			} else {
				flushBare();
				quoted = true;
			}
			continue;
		}

		if (quoted) phrase += char;
		else if (/\s/.test(char)) flushBare();
		else bare += char;
	}

	if (quoted) flushPhrase();
	else flushBare();

	return terms;
}

/** Returns null when there is nothing to search for. */
export function buildMatchQuery(input: string): string | null {
	const terms = splitTerms(input);
	if (terms.length === 0) return null;

	return terms
		.map((term, index) => {
			const quoted = `"${term.text.replace(/"/g, '""')}"`;
			const prefix = index === terms.length - 1 && !term.quoted;
			return prefix ? `${quoted}*` : quoted;
		})
		.join(' ');
}

const ESCAPES: Record<string, string> = {
	'&': '&amp;',
	'<': '&lt;',
	'>': '&gt;',
	'"': '&quot;',
	"'": '&#39;'
};

/**
 * Renders an FTS snippet safely: all source text is escaped first, then the private highlight
 * markers become `<mark>` tags. Article text can therefore never inject HTML, even when it
 * contains literal `<mark>` or script tags.
 */
export function renderHighlighted(value: string): string {
	return value
		.replace(/[&<>"']/g, (char) => ESCAPES[char])
		.split(HIGHLIGHT_OPEN)
		.join('<mark>')
		.split(HIGHLIGHT_CLOSE)
		.join('</mark>');
}
