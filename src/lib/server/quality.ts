export type ContentSize = {
	/** Characters of readable text. */
	textLength: number;
	/** Whitespace-separated words of readable text. */
	wordCount: number;
};

export function contentSize(text: string): ContentSize {
	const trimmed = text.trim();
	const words = trimmed ? trimmed.split(/\s+/).length : 0;
	return { textLength: trimmed.length, wordCount: words };
}

/**
 * "Try harder" may only overwrite existing content when it found more of the article. Words are
 * the primary measure; text length breaks ties so a re-render that adds characters but no words
 * still counts as an improvement.
 */
export function shouldReplaceContent(current: ContentSize | null, candidate: ContentSize): boolean {
	if (!current) return true;
	if (candidate.wordCount !== current.wordCount) {
		return candidate.wordCount > current.wordCount;
	}
	return candidate.textLength > current.textLength;
}
