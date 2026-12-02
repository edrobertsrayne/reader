import { describe, expect, it } from 'vitest';
import { buildMatchQuery, renderHighlighted } from './search.ts';

describe('buildMatchQuery', () => {
	it('returns no query for empty input', () => {
		expect(buildMatchQuery('')).toBeNull();
		expect(buildMatchQuery('   \t\n ')).toBeNull();
	});

	it('quotes plain terms and puts a prefix star on the last one', () => {
		expect(buildMatchQuery('quiet web')).toBe('"quiet" "web"*');
		expect(buildMatchQuery('  quiet   web  ')).toBe('"quiet" "web"*');
	});

	it('keeps a quoted phrase exact and only prefixes a bare last word', () => {
		expect(buildMatchQuery('the "quiet web" now')).toBe('"the" "quiet web" "now"*');
		expect(buildMatchQuery('"quiet web"')).toBe('"quiet web"');
	});

	it('neutralises FTS operators and odd characters', () => {
		expect(buildMatchQuery('foo AND bar OR NOT baz NEAR')).toBe(
			'"foo" "AND" "bar" "OR" "NOT" "baz" "NEAR"*'
		);
		expect(buildMatchQuery('"a:b*')).toBe('"a:b*"');
		expect(buildMatchQuery('title:hello -world (paren)')).toBe('"title:hello" "-world" "(paren)"*');
		expect(buildMatchQuery(':*')).toBe('":*"*');
	});

	it('treats an unbalanced quote as an exact phrase, never an operator', () => {
		expect(buildMatchQuery('"quiet web')).toBe('"quiet web"');
		expect(buildMatchQuery('foo "bar baz')).toBe('"foo" "bar baz"');
	});

	it('drops empty quoted phrases', () => {
		expect(buildMatchQuery('""')).toBeNull();
		expect(buildMatchQuery('"" ""')).toBeNull();
		expect(buildMatchQuery('foo "" bar')).toBe('"foo" "bar"*');
	});
});

describe('renderHighlighted', () => {
	it('escapes snippet text and turns markers into mark tags', () => {
		expect(renderHighlighted('a \u0001quiet\u0002 <script>alert(1)</script>')).toBe(
			'a <mark>quiet</mark> &lt;script&gt;alert(1)&lt;/script&gt;'
		);
	});

	it('escapes quotes and ampersands', () => {
		expect(renderHighlighted(`Tom & "Jerry"`)).toBe('Tom &amp; &quot;Jerry&quot;');
	});
});
