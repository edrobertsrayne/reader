import { describe, expect, it } from 'vitest';
import {
	RECENT_ITEMS_KEY,
	RECENT_ITEMS_LIMIT,
	getRecentItems,
	recordRecentItem,
	type RecentItemsStorage
} from './recent-items.ts';

function memoryStorage(seed?: Record<string, string>): RecentItemsStorage & {
	data: Map<string, string>;
} {
	const data = new Map<string, string>(Object.entries(seed ?? {}));
	return {
		data,
		getItem: (key) => data.get(key) ?? null,
		setItem: (key, value) => {
			data.set(key, value);
		}
	};
}

function throwingStorage(): RecentItemsStorage {
	return {
		getItem() {
			throw new Error('storage unavailable');
		},
		setItem() {
			throw new Error('storage unavailable');
		}
	};
}

function item(id: string, title = `Article ${id}`, sourceName: string | null = 'Field Notes') {
	return { id, title, sourceName };
}

describe('recent items', () => {
	it('returns items newest first', () => {
		const storage = memoryStorage();

		recordRecentItem(item('first'), storage);
		recordRecentItem(item('second'), storage);
		recordRecentItem(item('third'), storage);

		expect(getRecentItems(storage)).toEqual([item('third'), item('second'), item('first')]);
	});

	it('moves an item that is opened again to the front without duplicating it', () => {
		const storage = memoryStorage();

		recordRecentItem(item('a'), storage);
		recordRecentItem(item('b'), storage);
		recordRecentItem(item('a', 'Article A again'), storage);

		expect(getRecentItems(storage)).toEqual([item('a', 'Article A again'), item('b')]);
	});

	it('keeps only the most recent five', () => {
		const storage = memoryStorage();

		for (let index = 0; index < RECENT_ITEMS_LIMIT + 3; index += 1) {
			recordRecentItem(item(`item-${index}`), storage);
		}

		const items = getRecentItems(storage);
		expect(items).toHaveLength(RECENT_ITEMS_LIMIT);
		expect(items[0].id).toBe(`item-${RECENT_ITEMS_LIMIT + 2}`);
		expect(items.at(-1)?.id).toBe('item-3');
	});

	it('preserves a missing source name', () => {
		const storage = memoryStorage();

		recordRecentItem(item('no-source', 'No source', null), storage);

		expect(getRecentItems(storage)).toEqual([item('no-source', 'No source', null)]);
	});

	it('reads as empty when storage holds broken JSON or the wrong shape', () => {
		expect(getRecentItems(memoryStorage({ [RECENT_ITEMS_KEY]: '{not json' }))).toEqual([]);
		expect(getRecentItems(memoryStorage({ [RECENT_ITEMS_KEY]: '{"id":"a"}' }))).toEqual([]);
		expect(getRecentItems(memoryStorage({ [RECENT_ITEMS_KEY]: 'null' }))).toEqual([]);
	});

	it('skips malformed entries and duplicate ids in stored data', () => {
		const stored = JSON.stringify([
			item('a'),
			{ id: 'broken' },
			{ id: 42, title: 'Wrong id', sourceName: null },
			item('a', 'Duplicate A'),
			item('b')
		]);

		expect(getRecentItems(memoryStorage({ [RECENT_ITEMS_KEY]: stored }))).toEqual([
			item('a'),
			item('b')
		]);
	});

	it('does nothing when storage is missing', () => {
		expect(() => recordRecentItem(item('a'), null)).not.toThrow();
		expect(getRecentItems(null)).toEqual([]);
	});

	it('does not throw when storage refuses to read or write', () => {
		const storage = throwingStorage();

		expect(() => recordRecentItem(item('a'), storage)).not.toThrow();
		expect(getRecentItems(storage)).toEqual([]);
	});
});
