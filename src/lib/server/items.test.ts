import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { now } from './clock.ts';
import { db } from './db/index.ts';
import { feed, feedSeen, item, itemContent, undo, user } from './db/schema.ts';
import { pollFeedOnce } from './feeds/store.ts';
import {
	countListItems,
	countViewItems,
	deleteItemForUser,
	isUrlSaved,
	listItems
} from './items.ts';
import { markDone } from './triage.ts';
import { undoLast } from './undo.ts';

const mocks = vi.hoisted(() => ({ fetchPage: vi.fn() }));

vi.mock('./safe-fetch.ts', async (importOriginal) => ({
	...(await importOriginal<typeof import('./safe-fetch.ts')>()),
	fetchPage: mocks.fetchPage
}));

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
	guid?: string | null;
	title?: string;
	content?: { html: string; text: string };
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
			guid: seed.guid ?? null,
			title: seed.title ?? '',
			savedAt: seed.savedAt ?? null,
			enteredInboxAt: at,
			extractStatus: 'ok',
			createdAt: at,
			updatedAt: at
		})
		.run();

	if (seed.content) {
		db.insert(itemContent)
			.values({
				itemId: seed.id,
				html: seed.content.html,
				text: seed.content.text,
				extractor: 'test@1',
				extractedAt: at
			})
			.run();
	}
}

function createFeed(id: string, userId = 'user-1'): void {
	const at = now();
	db.insert(feed)
		.values({
			id,
			userId,
			url: `https://example.com/${id}.xml`,
			title: 'Fixture',
			nextPollAt: new Date(at.getTime() - 60_000),
			createdAt: at,
			updatedAt: at
		})
		.run();
}

beforeEach(() => {
	mocks.fetchPage.mockReset();
	db.delete(itemContent).run();
	db.delete(item).run();
	db.delete(feed).run();
	db.delete(undo).run();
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

const RSS_ENTRY = `<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0">
	<channel>
		<title>Fixture</title>
		<link>https://example.com/</link>
		<description>A fixture.</description>
		<item><title>Entry</title><link>https://example.com/deleted</link><guid>g1</guid></item>
	</channel>
</rss>`;

function countRows(sql: string, ...params: unknown[]): number {
	return (db.$client.prepare(sql).get(...params) as { n: number }).n;
}

function ftsMatches(term: string): unknown[] {
	return db.$client.prepare('SELECT rowid FROM item_fts WHERE item_fts MATCH ?').all(term);
}

describe('deleteItemForUser', () => {
	it('removes the item and its content', () => {
		createItem({
			id: 'gone',
			userId: 'user-1',
			normalizedUrl: 'https://example.com/gone',
			content: { html: '<p>Body</p>', text: 'Body' }
		});

		expect(deleteItemForUser('user-1', 'gone')).toBe(true);
		expect(countRows('SELECT count(*) AS n FROM item WHERE id = ?', 'gone')).toBe(0);
		expect(countRows('SELECT count(*) AS n FROM item_content WHERE item_id = ?', 'gone')).toBe(0);
	});

	it("does not delete another user's item", () => {
		createItem({
			id: 'theirs',
			userId: 'user-2',
			normalizedUrl: 'https://example.com/theirs',
			content: { html: '<p>Body</p>', text: 'Body' }
		});

		expect(deleteItemForUser('user-1', 'theirs')).toBe(false);
		expect(countRows('SELECT count(*) AS n FROM item WHERE id = ?', 'theirs')).toBe(1);
		expect(countRows('SELECT count(*) AS n FROM item_content WHERE item_id = ?', 'theirs')).toBe(1);
	});

	it('returns false for an unknown id', () => {
		expect(deleteItemForUser('user-1', 'missing')).toBe(false);
		expect(countRows('SELECT count(*) AS n FROM item')).toBe(0);
	});

	it('remembers a feed entry so the next poll skips it', async () => {
		createFeed('feed-1');
		createItem({
			id: 'entry',
			userId: 'user-1',
			normalizedUrl: 'https://example.com/deleted',
			feedId: 'feed-1',
			guid: 'g1'
		});

		expect(deleteItemForUser('user-1', 'entry')).toBe(true);

		const seen = db.select().from(feedSeen).all();
		expect(seen).toHaveLength(1);
		expect(seen[0]).toMatchObject({
			feedId: 'feed-1',
			guid: 'g1',
			normalizedUrl: 'https://example.com/deleted'
		});

		mocks.fetchPage.mockResolvedValue({
			finalUrl: new URL('https://example.com/feed-1.xml'),
			status: 200,
			contentType: 'application/rss+xml',
			body: RSS_ENTRY,
			etag: null,
			lastModified: null
		});
		const poll = await pollFeedOnce('feed-1');
		expect(poll.newItems).toBe(0);
		expect(
			countRows(
				'SELECT count(*) AS n FROM item WHERE normalized_url = ?',
				'https://example.com/deleted'
			)
		).toBe(0);
	});

	it('does not record feed_seen when the feed is gone', () => {
		createItem({
			id: 'kept',
			userId: 'user-1',
			normalizedUrl: 'https://example.com/kept',
			feedId: null
		});

		expect(deleteItemForUser('user-1', 'kept')).toBe(true);
		expect(countRows('SELECT count(*) AS n FROM feed_seen')).toBe(0);
	});

	it('does not throw when feed_seen already covers the entry', () => {
		createFeed('feed-1');
		createItem({
			id: 'entry',
			userId: 'user-1',
			normalizedUrl: 'https://example.com/deleted',
			feedId: 'feed-1',
			guid: 'g1'
		});
		db.insert(feedSeen)
			.values({
				feedId: 'feed-1',
				guid: 'g1',
				normalizedUrl: 'https://example.com/deleted',
				createdAt: now()
			})
			.run();

		expect(deleteItemForUser('user-1', 'entry')).toBe(true);
		expect(countRows('SELECT count(*) AS n FROM feed_seen')).toBe(1);
	});

	it('clears an undo snapshot that references the deleted item', () => {
		createItem({ id: 'a', userId: 'user-1', normalizedUrl: 'https://example.com/a' });
		createItem({ id: 'b', userId: 'user-1', normalizedUrl: 'https://example.com/b' });
		markDone('user-1', ['a', 'b']);

		expect(deleteItemForUser('user-1', 'a')).toBe(true);
		expect(countRows('SELECT count(*) AS n FROM undo WHERE user_id = ?', 'user-1')).toBe(0);
		expect(undoLast('user-1').restored).toBe(0);
	});

	it('leaves an undo snapshot that does not reference the deleted item', () => {
		createItem({ id: 'a', userId: 'user-1', normalizedUrl: 'https://example.com/a' });
		createItem({ id: 'b', userId: 'user-1', normalizedUrl: 'https://example.com/b' });
		const token = markDone('user-1', ['b']).undoToken;

		expect(deleteItemForUser('user-1', 'a')).toBe(true);
		const saved = db.$client.prepare('SELECT token FROM undo WHERE user_id = ?').get('user-1') as
			{ token: string } | undefined;
		expect(saved?.token).toBe(token);
	});

	it('never records an undo snapshot of its own', () => {
		createItem({ id: 'a', userId: 'user-1', normalizedUrl: 'https://example.com/a' });

		expect(deleteItemForUser('user-1', 'a')).toBe(true);
		expect(countRows('SELECT count(*) AS n FROM undo')).toBe(0);
	});

	it('removes the item from the search index', () => {
		createItem({
			id: 'searchable',
			userId: 'user-1',
			normalizedUrl: 'https://example.com/searchable',
			title: 'The Wombatzz Gazette',
			content: { html: '<p>Body</p>', text: 'A quokkazz report.' }
		});

		expect(ftsMatches('wombatzz')).toHaveLength(1);
		expect(deleteItemForUser('user-1', 'searchable')).toBe(true);
		expect(ftsMatches('wombatzz')).toHaveLength(0);
		expect(ftsMatches('quokkazz')).toHaveLength(0);
	});
});

describe('inbox filters', () => {
	beforeEach(() => {
		createFeed('feed-1');
		createItem({
			id: 'feed-new',
			userId: 'user-1',
			normalizedUrl: 'https://e.com/1',
			feedId: 'feed-1'
		});
		createItem({
			id: 'feed-seen',
			userId: 'user-1',
			normalizedUrl: 'https://e.com/2',
			feedId: 'feed-1'
		});
		createItem({
			id: 'saved-new',
			userId: 'user-1',
			normalizedUrl: 'https://e.com/3',
			savedAt: now()
		});
		createItem({
			id: 'other-user',
			userId: 'user-2',
			normalizedUrl: 'https://e.com/4',
			savedAt: now()
		});
		db.update(item).set({ readAt: now() }).where(eq(item.id, 'feed-seen')).run();
	});

	const ids = (filter: Parameters<typeof listItems>[3]) =>
		listItems('user-1', 'inbox', null, filter)
			.items.map((row) => row.id)
			.sort();

	it('narrows the list to new, feed or saved items of the user', () => {
		expect(ids('all')).toEqual(['feed-new', 'feed-seen', 'saved-new']);
		expect(ids('new')).toEqual(['feed-new', 'saved-new']);
		expect(ids('feeds')).toEqual(['feed-new', 'feed-seen']);
		expect(ids('saved')).toEqual(['saved-new']);
	});

	it('counts what each filter leaves, matching the lists', () => {
		expect(countListItems('user-1', { view: 'inbox' })).toEqual({
			all: 3,
			new: 2,
			feeds: 2,
			saved: 1
		});
	});

	it('counts the items of one feed', () => {
		expect(countListItems('user-1', { feedId: 'feed-1' })).toEqual({
			all: 2,
			new: 1,
			feeds: 2,
			saved: 0
		});
	});

	it('counts zeros for an empty view', () => {
		expect(countListItems('user-1', { view: 'done' })).toEqual({
			all: 0,
			new: 0,
			feeds: 0,
			saved: 0
		});
	});
});

describe('sidebar view counts', () => {
	it('counts every view in one pass, including overlapping saved and pinned items', () => {
		createItem({ id: 'inbox', userId: 'user-1', normalizedUrl: 'https://e.com/inbox' });
		createItem({
			id: 'done-saved',
			userId: 'user-1',
			normalizedUrl: 'https://e.com/done',
			savedAt: now()
		});
		createItem({ id: 'snoozed', userId: 'user-1', normalizedUrl: 'https://e.com/snoozed' });
		createItem({
			id: 'theirs',
			userId: 'user-2',
			normalizedUrl: 'https://e.com/theirs',
			savedAt: now()
		});

		db.update(item).set({ state: 'done', pinned: true }).where(eq(item.id, 'done-saved')).run();
		db.update(item).set({ state: 'snoozed' }).where(eq(item.id, 'snoozed')).run();
		db.update(item).set({ pinned: true }).where(eq(item.id, 'inbox')).run();

		expect(countViewItems('user-1')).toEqual({
			inbox: 1,
			saved: 1,
			done: 1,
			pinned: 2,
			all: 3
		});
	});

	it('counts zeros for a new user', () => {
		expect(countViewItems('user-2')).toEqual({ inbox: 0, saved: 0, done: 0, pinned: 0, all: 0 });
	});
});
