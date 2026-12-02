import { describe, expect, it } from 'vitest';
import {
	ASKED_KEY,
	ASKED_LIMIT,
	clipboardUrl,
	hasBeenAsked,
	markAsked
} from './clipboard-prompt.ts';

type TestStorage = {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
};

/** Minimal in-memory stand-in for localStorage. */
function memoryStorage(seed?: Record<string, string>): TestStorage & { data: Map<string, string> } {
	const data = new Map<string, string>(Object.entries(seed ?? {}));
	return {
		data,
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => {
			data.set(key, value);
		}
	};
}

function throwingStorage(): TestStorage {
	return {
		getItem() {
			throw new Error('storage unavailable');
		},
		setItem() {
			throw new Error('storage unavailable');
		}
	};
}

describe('clipboardUrl', () => {
	it('returns the normalized URL for a single copied link', () => {
		expect(clipboardUrl('  https://Example.com/a/?utm_source=x#y  ')).toBe('https://example.com/a');
	});

	it('returns null for anything that is not a single http(s) URL', () => {
		const cases = [
			'',
			'hello',
			'example.com/a',
			'ftp://x.com',
			'mailto:a@b.c',
			'javascript:alert(1)',
			'https://a.com https://b.com',
			'Read this: https://a.com/b',
			'https://a.com/b\nhttps://c.com/d',
			'http://',
			`https://example.com/${'x'.repeat(2049)}`
		];

		for (const text of cases) {
			expect(clipboardUrl(text), text).toBeNull();
		}
	});

	it("returns null for reader's own links", () => {
		expect(
			clipboardUrl('https://reader.example.com/article', 'https://reader.example.com')
		).toBeNull();
		expect(clipboardUrl('https://reader.example.com/article')).toBe(
			'https://reader.example.com/article'
		);
	});
});

describe('asked store', () => {
	it('remembers a URL once it has been asked about', () => {
		const storage = memoryStorage();

		expect(hasBeenAsked('https://example.com/asked-once', storage)).toBe(false);
		markAsked('https://example.com/asked-once', storage);
		expect(hasBeenAsked('https://example.com/asked-once', storage)).toBe(true);
	});

	it('matches variants that normalize to the same URL', () => {
		const storage = memoryStorage();

		markAsked('https://example.com/variant/?utm_source=news&fbclid=abc#frag', storage);

		expect(hasBeenAsked('https://example.com/variant', storage)).toBe(true);
		expect(hasBeenAsked('https://EXAMPLE.com/variant/?utm_medium=email', storage)).toBe(true);
	});

	it('writes normalized URLs and caps the list at the limit, dropping the oldest', () => {
		const storage = memoryStorage();

		for (let index = 0; index < ASKED_LIMIT + 50; index += 1) {
			markAsked(`https://example.com/capped/${index}`, storage);
		}

		const stored = JSON.parse(storage.data.get(ASKED_KEY) ?? '[]') as string[];
		expect(stored).toHaveLength(ASKED_LIMIT);
		expect(stored[0]).toBe('https://example.com/capped/50');
		expect(stored[stored.length - 1]).toBe(`https://example.com/capped/${ASKED_LIMIT + 49}`);
	});

	it('reads as empty and does not throw when the storage is corrupt or unavailable', () => {
		const corrupt = memoryStorage({ [ASKED_KEY]: '{not json' });
		expect(hasBeenAsked('https://example.com/corrupt', corrupt)).toBe(false);

		const notAList = memoryStorage({ [ASKED_KEY]: '{"url":"https://example.com/x"}' });
		expect(hasBeenAsked('https://example.com/not-a-list', notAList)).toBe(false);

		const throwing = throwingStorage();
		expect(() => markAsked('https://example.com/throwing', throwing)).not.toThrow();
		expect(() => hasBeenAsked('https://example.com/throwing', throwing)).not.toThrow();
		expect(hasBeenAsked('https://example.com/still-empty', throwing)).toBe(false);
	});
});
