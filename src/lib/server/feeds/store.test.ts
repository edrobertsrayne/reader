import { beforeEach, describe, expect, it } from 'vitest';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import { feed, item, itemContent, user } from '../db/schema.ts';
import { countFeedInboxItems, isSubscribedToFeed } from './store.ts';

function createUser(id: string): void {
	db.insert(user)
		.values({ id, name: id, email: `${id}@example.com` })
		.run();
}

function createFeed(id: string, userId: string, url: string): void {
	const at = now();
	db.insert(feed).values({ id, userId, url, title: 'Example', createdAt: at, updatedAt: at }).run();
}

beforeEach(() => {
	db.delete(itemContent).run();
	db.delete(item).run();
	db.delete(feed).run();
	db.delete(user).run();
	createUser('user-1');
	createUser('user-2');
});

describe('isSubscribedToFeed', () => {
	it('is true for a feed the user subscribes to, after normalization', () => {
		createFeed('feed-1', 'user-1', 'https://example.com/feed.xml');

		expect(isSubscribedToFeed('user-1', 'https://example.com/feed.xml')).toBe(true);
		expect(isSubscribedToFeed('user-1', 'https://EXAMPLE.com/feed.xml/')).toBe(true);
		expect(isSubscribedToFeed('user-1', 'https://example.com/feed.xml?utm_source=x')).toBe(true);
	});

	it("is false for another user's feed", () => {
		createFeed('feed-1', 'user-2', 'https://example.com/feed.xml');

		expect(isSubscribedToFeed('user-1', 'https://example.com/feed.xml')).toBe(false);
	});

	it('is false when there is no matching feed', () => {
		createFeed('feed-1', 'user-1', 'https://example.com/feed.xml');

		expect(isSubscribedToFeed('user-1', 'https://example.com/other.xml')).toBe(false);
	});

	it('is false for an invalid URL', () => {
		expect(isSubscribedToFeed('user-1', 'not a url')).toBe(false);
		expect(isSubscribedToFeed('user-1', 'ftp://example.com/feed.xml')).toBe(false);
	});
});

function createItem(id: string, userId: string, feedId: string, state: 'inbox' | 'done'): void {
	const at = now();
	db.insert(item)
		.values({
			id,
			userId,
			url: `https://example.com/${id}`,
			normalizedUrl: `https://example.com/${id}`,
			feedId,
			title: id,
			state,
			enteredInboxAt: at,
			extractStatus: 'ok',
			createdAt: at,
			updatedAt: at
		})
		.run();
}

describe('countFeedInboxItems', () => {
	it('counts inbox items per feed for this user only', () => {
		createFeed('feed-1', 'user-1', 'https://example.com/one.xml');
		createFeed('feed-2', 'user-1', 'https://example.com/two.xml');
		createFeed('feed-3', 'user-2', 'https://example.com/three.xml');

		createItem('a', 'user-1', 'feed-1', 'inbox');
		createItem('b', 'user-1', 'feed-1', 'inbox');
		createItem('c', 'user-1', 'feed-1', 'done');
		createItem('d', 'user-1', 'feed-2', 'inbox');
		createItem('e', 'user-2', 'feed-3', 'inbox');

		expect(countFeedInboxItems('user-1')).toEqual({ 'feed-1': 2, 'feed-2': 1 });
	});

	it('returns no entries when every feed item is done', () => {
		createFeed('feed-1', 'user-1', 'https://example.com/one.xml');
		createItem('a', 'user-1', 'feed-1', 'done');

		expect(countFeedInboxItems('user-1')).toEqual({});
	});
});
