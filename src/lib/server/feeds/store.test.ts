import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import { feed, item, itemContent, user } from '../db/schema.ts';
import { undoLast } from '../undo.ts';
import { countFeedInboxItems, isSubscribedToFeed, markAllFeedDone } from './store.ts';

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

function createItem(
	id: string,
	userId: string,
	feedId: string,
	state: 'inbox' | 'snoozed' | 'done',
	overrides: Partial<typeof item.$inferInsert> = {}
): void {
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
			updatedAt: at,
			...overrides
		})
		.run();
}

function readItem(id: string): typeof item.$inferSelect | undefined {
	return db.select().from(item).where(eq(item.id, id)).get();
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

describe('markAllFeedDone', () => {
	it('marks every non-done item in one feed done and undo restores each state', () => {
		const earlier = new Date(now().getTime() - 60_000);
		const snoozeUntil = new Date(now().getTime() + 24 * 60 * 60 * 1000);
		createFeed('feed-1', 'user-1', 'https://example.com/one.xml');
		createFeed('feed-2', 'user-1', 'https://example.com/two.xml');
		createFeed('feed-3', 'user-2', 'https://example.com/three.xml');

		createItem('pinned', 'user-1', 'feed-1', 'inbox', {
			pinned: true,
			readAt: earlier
		});
		createItem('snoozed', 'user-1', 'feed-1', 'snoozed', {
			snoozeUntil
		});
		createItem('already-done', 'user-1', 'feed-1', 'done', {
			doneAt: earlier
		});
		createItem('other-feed', 'user-1', 'feed-2', 'inbox');
		createItem('other-user', 'user-2', 'feed-3', 'inbox');

		expect(markAllFeedDone('user-1', 'feed-3')).toBeNull();

		const result = markAllFeedDone('user-1', 'feed-1');
		expect(result).toMatchObject({ changed: 2 });
		expect(result?.undoToken).toBeTruthy();

		expect(readItem('pinned')).toMatchObject({ state: 'done', pinned: true });
		expect(readItem('pinned')?.readAt?.getTime()).toBe(earlier.getTime());
		expect(readItem('snoozed')).toMatchObject({ state: 'done', snoozeUntil: null });
		expect(readItem('snoozed')?.readAt).not.toBeNull();
		expect(readItem('already-done')?.doneAt?.getTime()).toBe(earlier.getTime());
		expect(readItem('other-feed')?.state).toBe('inbox');
		expect(readItem('other-user')?.state).toBe('inbox');

		undoLast('user-1', result!.undoToken!);

		expect(readItem('pinned')).toMatchObject({ state: 'inbox', pinned: true });
		expect(readItem('pinned')?.readAt?.getTime()).toBe(earlier.getTime());
		expect(readItem('snoozed')?.state).toBe('snoozed');
		expect(readItem('snoozed')?.snoozeUntil?.getTime()).toBe(snoozeUntil.getTime());
		expect(readItem('snoozed')?.readAt).toBeNull();
		expect(readItem('already-done')?.state).toBe('done');
	});

	it('is a no-op when every item in the feed is already done', () => {
		createFeed('feed-1', 'user-1', 'https://example.com/one.xml');
		createItem('done', 'user-1', 'feed-1', 'done');

		expect(markAllFeedDone('user-1', 'feed-1')).toEqual({
			undoToken: null,
			changed: 0
		});
	});
});
