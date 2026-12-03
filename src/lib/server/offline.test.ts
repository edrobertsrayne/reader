import { beforeEach, describe, expect, it } from 'vitest';
import { now } from './clock.ts';
import { db } from './db/index.ts';
import { item, itemContent, user } from './db/schema.ts';
import { getOfflineArticles, listOfflineVersions } from './offline.ts';

type Seed = {
	id: string;
	userId?: string;
	savedAt?: Date | null;
	feedId?: string | null;
	content?: boolean;
	extractedAt?: Date;
	title?: string;
};

function seedItem({
	id,
	userId = 'user-1',
	savedAt = now(),
	feedId = null,
	content = true,
	extractedAt = now(),
	title = `Article ${id}`
}: Seed): void {
	const at = now();
	db.insert(item)
		.values({
			id,
			userId,
			url: `https://example.com/${id}`,
			normalizedUrl: `https://example.com/${id}`,
			feedId,
			title,
			author: 'Ada',
			siteName: 'Example',
			publishedAt: at,
			savedAt,
			enteredInboxAt: at,
			wordCount: 500,
			extractStatus: 'ok',
			createdAt: at,
			updatedAt: at
		})
		.run();

	if (content) {
		db.insert(itemContent)
			.values({
				itemId: id,
				html: `<p>Body of ${id}</p>`,
				text: `Body of ${id}`,
				extractor: 'readability@1.0.0',
				extractedAt
			})
			.run();
	}
}

beforeEach(() => {
	db.delete(item).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
	db.insert(user).values({ id: 'user-2', name: 'Other', email: 'other@example.com' }).run();
});

describe('listOfflineVersions', () => {
	it('lists saved items that have content, with extractedAt as the version', () => {
		const extractedAt = new Date('2026-01-02T03:04:05.000Z');
		seedItem({ id: 'saved', extractedAt });

		expect(listOfflineVersions('user-1')).toEqual([
			{ id: 'saved', version: extractedAt.getTime() }
		]);
	});

	it('leaves out unsaved feed items, other users and saved items without content', () => {
		seedItem({ id: 'unsaved-feed', savedAt: null, feedId: 'feed-1' });
		seedItem({ id: 'other-user', userId: 'user-2' });
		seedItem({ id: 'no-content', content: false });

		expect(listOfflineVersions('user-1')).toEqual([]);
	});

	it('uses extractedAt rather than the item updatedAt', () => {
		const extractedAt = new Date('2025-06-01T00:00:00.000Z');
		seedItem({ id: 'a', extractedAt });

		// Progress and read changes bump updatedAt; the version must not move with them.
		db.update(item)
			.set({ updatedAt: new Date('2026-12-01T00:00:00.000Z') })
			.run();

		expect(listOfflineVersions('user-1')[0].version).toBe(extractedAt.getTime());
	});
});

describe('getOfflineArticles', () => {
	it('returns the full article for the caller’s saved ids', () => {
		const extractedAt = new Date('2026-02-03T04:05:06.000Z');
		seedItem({ id: 'a', extractedAt, title: 'A quiet piece' });

		const [article] = getOfflineArticles('user-1', ['a']);

		expect(article).toMatchObject({
			id: 'a',
			url: 'https://example.com/a',
			title: 'A quiet piece',
			author: 'Ada',
			siteName: 'Example',
			wordCount: 500,
			extractor: 'readability@1.0.0',
			html: '<p>Body of a</p>',
			version: extractedAt.getTime()
		});
		expect(article.savedAt).toBeTypeOf('number');
		expect(article.publishedAt).toBeTypeOf('number');
	});

	it('silently omits unknown ids, other users and unsaved items', () => {
		seedItem({ id: 'mine' });
		seedItem({ id: 'theirs', userId: 'user-2' });
		seedItem({ id: 'unsaved', savedAt: null });

		expect(getOfflineArticles('user-1', ['mine', 'theirs', 'unsaved', 'missing'])).toMatchObject([
			{ id: 'mine' }
		]);
	});

	it('returns nothing for an empty id list', () => {
		seedItem({ id: 'a' });
		expect(getOfflineArticles('user-1', [])).toEqual([]);
	});
});
