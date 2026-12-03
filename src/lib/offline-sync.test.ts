import { describe, expect, it, vi } from 'vitest';
import { defaultTypography } from './server/db/schema.ts';
import {
	createMemoryOfflineStore,
	OFFLINE_USER_KEY,
	type OfflineArticle
} from './offline-store.ts';
import {
	cacheOfflineArticle,
	clearOfflineCache,
	planSync,
	switchOfflineUser,
	syncOffline,
	toOfflineArticle,
	type OfflineApi,
	type OfflineStorage
} from './offline-sync.ts';

type ServerItem = { id: string; version: number };

function json(body: unknown, status = 200): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { 'content-type': 'application/json' }
	});
}

function article(id: string, version: number, savedAt = 1_000): OfflineArticle {
	return {
		id,
		url: `https://example.com/${id}`,
		title: `Article ${id}`,
		author: null,
		siteName: null,
		sourceName: null,
		publishedAt: null,
		savedAt,
		wordCount: null,
		leadImageUrl: null,
		extractor: 'readability@1.0.0',
		html: `<p>Body of ${id}</p>`,
		version
	};
}

function memoryStorage(initial: Record<string, string> = {}): OfflineStorage & {
	values: Map<string, string>;
} {
	const values = new Map(Object.entries(initial));

	return {
		values,
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => void values.set(key, value),
		removeItem: (key) => void values.delete(key)
	};
}

/** Storage that records each pointer write, so a test can assert it happens after the delete. */
function recordingStorage(initial: Record<string, string>, calls: string[]): OfflineStorage {
	const values = new Map(Object.entries(initial));

	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => {
			calls.push(`pointer:${value}`);
			values.set(key, value);
		},
		removeItem: (key) => void values.delete(key)
	};
}

/** A fake GET /api/offline that records each ids batch it is asked for. */
function fakeApi(items: ServerItem[], typography = defaultTypography) {
	const batches: string[][] = [];
	const versions = new Map(items.map((item) => [item.id, item.version]));

	const api: OfflineApi = (path) => {
		const url = new URL(path, 'http://localhost');
		const ids = url.searchParams.get('ids');

		if (ids === null) {
			return Promise.resolve(
				json({
					typography,
					items: items.map(({ id, version }) => ({ id, version }))
				})
			);
		}

		const requested = ids.split(',');
		batches.push(requested);
		return Promise.resolve(
			json({
				articles: requested.map((id) => article(id, versions.get(id) ?? 0))
			})
		);
	};

	return { api, batches };
}

function seedServer(count: number): ServerItem[] {
	return Array.from({ length: count }, (_, index) => ({
		id: `item-${String(index).padStart(2, '0')}`,
		version: 100 + index
	}));
}

describe('planSync', () => {
	it('fetches new and changed ids and deletes the ones no longer saved', () => {
		const cached = new Map([
			['same', 1],
			['changed', 1],
			['removed', 1]
		]);

		const plan = planSync(cached, [
			{ id: 'same', version: 1 },
			{ id: 'changed', version: 2 },
			{ id: 'new', version: 1 }
		]);

		expect(plan.fetch.sort()).toEqual(['changed', 'new']);
		expect(plan.delete).toEqual(['removed']);
	});

	it('leaves an unchanged article in neither list', () => {
		const plan = planSync(new Map([['same', 5]]), [{ id: 'same', version: 5 }]);
		expect(plan).toEqual({ fetch: [], delete: [] });
	});
});

describe('syncOffline', () => {
	it('stores every saved article and the typography on the first run', async () => {
		const store = createMemoryOfflineStore();
		const storage = memoryStorage();
		const { api, batches } = fakeApi([
			{ id: 'a', version: 1 },
			{ id: 'b', version: 2 }
		]);

		const result = await syncOffline({ userId: 'user-1', store, api, storage });

		expect(result.fetched.sort()).toEqual(['a', 'b']);
		expect((await store.list()).map((entry) => entry.id).sort()).toEqual(['a', 'b']);
		expect((await store.get('a'))?.html).toBe('<p>Body of a</p>');
		expect(await store.getTypography()).toEqual(defaultTypography);
		expect(batches).toHaveLength(1);
		expect(storage.getItem(OFFLINE_USER_KEY)).toBe('user-1');
	});

	it('does not ask for ids when nothing changed since the last run', async () => {
		const store = createMemoryOfflineStore();
		const storage = memoryStorage();
		const items = [
			{ id: 'a', version: 1 },
			{ id: 'b', version: 2 }
		];

		await syncOffline({ userId: 'user-1', store, api: fakeApi(items).api, storage });

		const second = fakeApi(items);
		const result = await syncOffline({ userId: 'user-1', store, api: second.api, storage });

		expect(result).toEqual({ fetched: [], deleted: [] });
		expect(second.batches).toEqual([]);
	});

	it('refetches only the article whose version changed', async () => {
		const store = createMemoryOfflineStore();
		const storage = memoryStorage();

		await syncOffline({
			userId: 'user-1',
			store,
			api: fakeApi([
				{ id: 'a', version: 1 },
				{ id: 'b', version: 1 }
			]).api,
			storage
		});

		const updated = fakeApi([
			{ id: 'a', version: 2 },
			{ id: 'b', version: 1 }
		]);
		const result = await syncOffline({ userId: 'user-1', store, api: updated.api, storage });

		expect(result).toEqual({ fetched: ['a'], deleted: [] });
		expect(updated.batches).toEqual([['a']]);
		expect((await store.get('a'))?.version).toBe(2);
		expect((await store.get('b'))?.version).toBe(1);
	});

	it('deletes an article that is no longer saved on the server', async () => {
		const store = createMemoryOfflineStore();
		const storage = memoryStorage();

		await syncOffline({
			userId: 'user-1',
			store,
			api: fakeApi([
				{ id: 'a', version: 1 },
				{ id: 'b', version: 1 }
			]).api,
			storage
		});

		const result = await syncOffline({
			userId: 'user-1',
			store,
			api: fakeApi([{ id: 'a', version: 1 }]).api,
			storage
		});

		expect(result).toEqual({ fetched: [], deleted: ['b'] });
		expect(await store.get('b')).toBeNull();
	});

	it('fetches changed ids in batches of at most twenty', async () => {
		const store = createMemoryOfflineStore();
		const storage = memoryStorage();
		const { api, batches } = fakeApi(seedServer(45));

		await syncOffline({ userId: 'user-1', store, api, storage });

		expect(batches.map((batch) => batch.length)).toEqual([20, 20, 5]);
		expect((await store.versions()).size).toBe(45);
	});

	it.each([
		['a network error', () => Promise.reject(new TypeError('Failed to fetch'))],
		['a 401', () => Promise.resolve(json({ message: 'Unauthorized' }, 401))],
		['a 500', () => Promise.resolve(json({ message: 'boom' }, 500))]
	])('leaves the cache untouched after %s', async (_label, failing) => {
		const store = createMemoryOfflineStore();
		const storage = memoryStorage();
		await store.putMany([article('cached', 7)]);

		const api: OfflineApi = async () => failing();

		const result = await syncOffline({ userId: 'user-1', store, api, storage });

		expect(result).toEqual({ fetched: [], deleted: [] });
		expect((await store.versions()).get('cached')).toBe(7);
		expect((await store.list()).map((entry) => entry.id)).toEqual(['cached']);
	});

	it('deletes the previous user database before writing the new pointer', async () => {
		const store = createMemoryOfflineStore();
		const storage = memoryStorage({ [OFFLINE_USER_KEY]: 'old-user' });
		const deleter = vi.fn(async () => {});
		const { api } = fakeApi([{ id: 'a', version: 1 }]);

		await syncOffline({ userId: 'new-user', store, api, storage, deleter });

		expect(deleter).toHaveBeenCalledWith('old-user');
		expect(storage.getItem(OFFLINE_USER_KEY)).toBe('new-user');
		expect((await store.get('a'))?.id).toBe('a');
	});

	it('keeps the same user pointer without deleting anything', async () => {
		const store = createMemoryOfflineStore();
		const storage = memoryStorage({ [OFFLINE_USER_KEY]: 'user-1' });
		const deleter = vi.fn(async () => {});

		await syncOffline({
			userId: 'user-1',
			store,
			api: fakeApi([{ id: 'a', version: 1 }]).api,
			storage,
			deleter
		});

		expect(deleter).not.toHaveBeenCalled();
	});
});

describe('clearOfflineCache', () => {
	it('deletes the pointer user database and removes the pointer', async () => {
		const storage = memoryStorage({ [OFFLINE_USER_KEY]: 'user-1' });
		const deleter = vi.fn(async () => {});

		await clearOfflineCache(storage, deleter);

		expect(deleter).toHaveBeenCalledWith('user-1');
		expect(storage.getItem(OFFLINE_USER_KEY)).toBeNull();
	});

	it('removes the pointer even when the deletion fails', async () => {
		const storage = memoryStorage({ [OFFLINE_USER_KEY]: 'user-1' });
		const deleter = vi.fn(() => Promise.reject(new Error('blocked')));

		await expect(clearOfflineCache(storage, deleter)).resolves.toBeUndefined();
		expect(storage.getItem(OFFLINE_USER_KEY)).toBeNull();
	});

	it('does nothing when there is no pointer', async () => {
		const storage = memoryStorage();
		const deleter = vi.fn(async () => {});

		await clearOfflineCache(storage, deleter);

		expect(deleter).not.toHaveBeenCalled();
	});
});

describe('switchOfflineUser', () => {
	it('deletes the previous user database before moving the pointer', async () => {
		const calls: string[] = [];
		const storage = recordingStorage({ [OFFLINE_USER_KEY]: 'user-a' }, calls);
		const deleter = vi.fn((userId: string) => {
			calls.push(`delete:${userId}`);
			return Promise.resolve();
		});

		await switchOfflineUser('user-b', storage, deleter);

		expect(calls).toEqual(['delete:user-a', 'pointer:user-b']);
		expect(storage.getItem(OFFLINE_USER_KEY)).toBe('user-b');
	});

	it('keeps the pointer without deleting anything for the same user', async () => {
		const storage = memoryStorage({ [OFFLINE_USER_KEY]: 'user-a' });
		const deleter = vi.fn(async () => {});

		await switchOfflineUser('user-a', storage, deleter);

		expect(deleter).not.toHaveBeenCalled();
		expect(storage.getItem(OFFLINE_USER_KEY)).toBe('user-a');
	});

	it('points at the new user even when the old database cannot be deleted', async () => {
		const storage = memoryStorage({ [OFFLINE_USER_KEY]: 'user-a' });
		const deleter = vi.fn(() => Promise.reject(new Error('blocked')));
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

		try {
			await switchOfflineUser('user-b', storage, deleter);
		} finally {
			warn.mockRestore();
		}

		expect(storage.getItem(OFFLINE_USER_KEY)).toBe('user-b');
	});
});

describe('cacheOfflineArticle', () => {
	it('deletes the previous user database and points at the new user', async () => {
		const storage = memoryStorage({ [OFFLINE_USER_KEY]: 'user-a' });
		const deleter = vi.fn(async () => {});

		await cacheOfflineArticle('user-b', article('a', 1), storage, deleter);

		expect(deleter).toHaveBeenCalledWith('user-a');
		expect(storage.getItem(OFFLINE_USER_KEY)).toBe('user-b');
	});

	it('does not delete the current user database', async () => {
		const storage = memoryStorage({ [OFFLINE_USER_KEY]: 'user-a' });
		const deleter = vi.fn(async () => {});

		await cacheOfflineArticle('user-a', article('a', 1), storage, deleter);

		expect(deleter).not.toHaveBeenCalled();
		expect(storage.getItem(OFFLINE_USER_KEY)).toBe('user-a');
	});
});

describe('toOfflineArticle', () => {
	const at = new Date('2026-01-02T03:04:05.000Z');

	const source = {
		id: 'item-1',
		url: 'https://example.com/a',
		title: 'A title',
		author: 'Ada',
		siteName: 'Example',
		sourceName: 'A Feed',
		publishedAt: at,
		savedAt: at,
		wordCount: 900,
		leadImageUrl: null,
		content: { html: '<p>Body</p>', extractor: 'readability@1.0.0', extractedAt: at }
	};

	it('maps a saved reader item and uses extractedAt as the version', () => {
		expect(toOfflineArticle(source)).toEqual({
			id: 'item-1',
			url: 'https://example.com/a',
			title: 'A title',
			author: 'Ada',
			siteName: 'Example',
			sourceName: 'A Feed',
			publishedAt: at.getTime(),
			savedAt: at.getTime(),
			wordCount: 900,
			leadImageUrl: null,
			extractor: 'readability@1.0.0',
			html: '<p>Body</p>',
			version: at.getTime()
		});
	});

	it('accepts epoch milliseconds as well as dates', () => {
		const numeric = {
			...source,
			savedAt: 42,
			publishedAt: 7,
			content: { ...source.content, extractedAt: 99 }
		};
		expect(toOfflineArticle(numeric)).toMatchObject({
			savedAt: 42,
			publishedAt: 7,
			version: 99
		});
	});

	it('is null for unsaved items and for items without content', () => {
		expect(toOfflineArticle({ ...source, savedAt: null })).toBeNull();
		expect(toOfflineArticle({ ...source, content: null })).toBeNull();
	});
});
