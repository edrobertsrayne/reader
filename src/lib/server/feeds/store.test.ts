import { beforeEach, describe, expect, it } from 'vitest';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import { feed, user } from '../db/schema.ts';
import { isSubscribedToFeed } from './store.ts';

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
