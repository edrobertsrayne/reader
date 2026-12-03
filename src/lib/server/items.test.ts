import { beforeEach, describe, expect, it } from 'vitest';
import { now } from './clock.ts';
import { db } from './db/index.ts';
import { feed, item, user } from './db/schema.ts';
import { isUrlSaved } from './items.ts';

function createUser(id: string): void {
	db.insert(user)
		.values({ id, name: id, email: `${id}@example.com` })
		.run();
}

type ItemSeed = {
	id: string;
	userId: string;
	normalizedUrl: string;
	savedAt?: Date | null;
	feedId?: string | null;
};

function createItem(seed: ItemSeed): void {
	const at = now();
	db.insert(item)
		.values({
			id: seed.id,
			userId: seed.userId,
			url: seed.normalizedUrl,
			normalizedUrl: seed.normalizedUrl,
			feedId: seed.feedId ?? null,
			savedAt: seed.savedAt ?? null,
			enteredInboxAt: at,
			extractStatus: 'ok',
			createdAt: at,
			updatedAt: at
		})
		.run();
}

beforeEach(() => {
	db.delete(item).run();
	db.delete(feed).run();
	db.delete(user).run();
	createUser('user-1');
	createUser('user-2');
});

describe('isUrlSaved', () => {
	it('is true for a saved item with the same normalized URL', () => {
		createItem({
			id: 'saved',
			userId: 'user-1',
			normalizedUrl: 'https://example.com/saved',
			savedAt: now()
		});

		expect(isUrlSaved('user-1', 'https://example.com/saved')).toBe(true);
	});

	it('normalizes the input before looking it up', () => {
		createItem({
			id: 'saved',
			userId: 'user-1',
			normalizedUrl: 'https://example.com/x',
			savedAt: now()
		});

		expect(isUrlSaved('user-1', 'https://Example.com/x/?utm_source=a#frag')).toBe(true);
	});

	it('is false when nothing matches', () => {
		expect(isUrlSaved('user-1', 'https://example.com/missing')).toBe(false);
	});

	it('is false for a feed item that has not been saved', () => {
		const at = now();
		db.insert(feed)
			.values({
				id: 'feed-1',
				userId: 'user-1',
				url: 'https://example.com/feed.xml',
				title: 'Fixture',
				createdAt: at,
				updatedAt: at
			})
			.run();
		createItem({
			id: 'feed-item',
			userId: 'user-1',
			normalizedUrl: 'https://example.com/entry',
			feedId: 'feed-1'
		});

		expect(isUrlSaved('user-1', 'https://example.com/entry')).toBe(false);
	});

	it("is false for another user's item", () => {
		createItem({
			id: 'theirs',
			userId: 'user-2',
			normalizedUrl: 'https://example.com/theirs',
			savedAt: now()
		});

		expect(isUrlSaved('user-1', 'https://example.com/theirs')).toBe(false);
		expect(isUrlSaved('user-2', 'https://example.com/theirs')).toBe(true);
	});
});
