import { afterEach, describe, expect, it, vi } from 'vitest';
import {
	openOfflineStore,
	createMemoryOfflineStore,
	deleteOfflineStore,
	offlineDbName,
	type OfflineArticle
} from './offline-store.ts';

const users: string[] = [];

function newUser(): string {
	const id = crypto.randomUUID();
	users.push(id);
	return id;
}

afterEach(async () => {
	for (const id of users.splice(0)) await deleteOfflineStore(id);
});

function article(
	id: string,
	savedAt: number,
	overrides: Partial<OfflineArticle> = {}
): OfflineArticle {
	return {
		id,
		url: `https://example.com/${id}`,
		title: `Article ${id}`,
		author: 'Ada',
		siteName: 'Example',
		sourceName: null,
		publishedAt: null,
		savedAt,
		wordCount: 1200,
		leadImageUrl: null,
		extractor: 'readability@1.0.0',
		html: `<p>Body of ${id}</p>`,
		version: 1000,
		...overrides
	};
}

describe('openOfflineStore', () => {
	it('round-trips articles, versions, deletions and typography', async () => {
		const userId = newUser();
		const store = await openOfflineStore(userId);

		await store.putMany([article('a', 1_000), article('b', 2_000)]);

		const versions = await store.versions();
		expect([...versions.entries()]).toEqual([
			['a', 1000],
			['b', 1000]
		]);

		const found = await store.get('a');
		expect(found?.html).toBe('<p>Body of a</p>');
		expect(await store.get('missing')).toBeNull();

		await store.putMany([article('a', 1_000, { html: '<p>new</p>', version: 2000 })]);
		expect((await store.get('a'))?.version).toBe(2000);

		await store.deleteMany(['a']);
		expect(await store.get('a')).toBeNull();
		expect(await store.versions()).toEqual(new Map([['b', 1000]]));

		expect(await store.getTypography()).toBeNull();
		await store.setTypography({ font: 'sans', size: 19, width: 'wide', lineHeight: 'loose' });
		expect(await store.getTypography()).toEqual({
			font: 'sans',
			size: 19,
			width: 'wide',
			lineHeight: 'loose'
		});

		store.close();
	});

	it('lists newest saves first and leaves the html out', async () => {
		const userId = newUser();
		const store = await openOfflineStore(userId);

		await store.putMany([
			article('old', 1_000),
			article('new', 3_000),
			article('tie-b', 2_000),
			article('tie-a', 2_000)
		]);

		const list = await store.list();

		expect(list.map((entry) => entry.id)).toEqual(['new', 'tie-b', 'tie-a', 'old']);
		expect(list[0]).not.toHaveProperty('html');
		expect(list[0].title).toBe('Article new');

		store.close();
	});

	it('deleteOfflineStore removes the database', async () => {
		const userId = newUser();
		const store = await openOfflineStore(userId);
		await store.putMany([article('a', 1_000)]);
		store.close();

		await deleteOfflineStore(userId);

		const names = (await indexedDB.databases()).map((db) => db.name);
		expect(names).not.toContain(offlineDbName(userId));
	});

	it('never throws when IndexedDB is unavailable', async () => {
		const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
		const broken = {
			open() {
				throw new Error('blocked by private mode');
			}
		} as unknown as IDBFactory;

		const store = await openOfflineStore('user-unavailable', broken);

		expect(await store.list()).toEqual([]);
		expect(await store.versions()).toEqual(new Map());
		expect(await store.get('a')).toBeNull();
		await store.putMany([article('a', 1_000)]);
		await store.deleteMany(['a']);
		expect(await store.getTypography()).toBeNull();
		store.close();

		expect(warn).toHaveBeenCalled();
		warn.mockRestore();
	});
});

describe('createMemoryOfflineStore', () => {
	it('mirrors the contract of the IndexedDB store', async () => {
		const store = createMemoryOfflineStore();
		await store.putMany([article('a', 1_000), article('b', 2_000)]);

		expect([...(await store.versions()).entries()]).toEqual([
			['a', 1000],
			['b', 1000]
		]);
		expect((await store.list()).map((entry) => entry.id)).toEqual(['b', 'a']);
		expect((await store.get('a'))?.title).toBe('Article a');

		await store.deleteMany(['a']);
		expect(await store.get('a')).toBeNull();

		await store.setTypography({ font: 'serif', size: 21, width: 'normal', lineHeight: 'normal' });
		expect(await store.getTypography()).toEqual({
			font: 'serif',
			size: 21,
			width: 'normal',
			lineHeight: 'normal'
		});
	});
});
