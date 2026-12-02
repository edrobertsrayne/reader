import { describe, expect, it } from 'vitest';
import { contentSize, shouldReplaceContent } from './quality.ts';

describe('contentSize', () => {
	it('counts words and characters in readable text', () => {
		expect(contentSize('  one two\tthree\n')).toEqual({ textLength: 13, wordCount: 3 });
		expect(contentSize('   ')).toEqual({ textLength: 0, wordCount: 0 });
	});
});

describe('shouldReplaceContent', () => {
	it('accepts the first result when there is nothing to replace', () => {
		expect(shouldReplaceContent(null, { textLength: 0, wordCount: 0 })).toBe(true);
	});

	it('replaces only a result with more words', () => {
		const current = { textLength: 1_000, wordCount: 180 };
		expect(shouldReplaceContent(current, { textLength: 900, wordCount: 181 })).toBe(true);
		expect(shouldReplaceContent(current, { textLength: 5_000, wordCount: 179 })).toBe(false);
	});

	it('uses text length to break a word-count tie', () => {
		const current = { textLength: 1_000, wordCount: 180 };
		expect(shouldReplaceContent(current, { textLength: 1_001, wordCount: 180 })).toBe(true);
		expect(shouldReplaceContent(current, { textLength: 1_000, wordCount: 180 })).toBe(false);
		expect(shouldReplaceContent(current, { textLength: 999, wordCount: 180 })).toBe(false);
	});
});
