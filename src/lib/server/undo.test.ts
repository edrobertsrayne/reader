import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { now } from './clock.ts';
import { db } from './db/index.ts';
import { feed, item, itemContent, undo, user } from './db/schema.ts';
import { expireFeedItems, unsubscribeFeed } from './feeds/store.ts';
import { getReaderItem } from './items.ts';
import { markDone } from './triage.ts';
import { undoLast } from './undo.ts';

const DAY = 24 * 60 * 60 * 1000;

function createUser(id = 'user-1'): void {
	db.insert(user)
		.values({ id, name: 'Owner', email: `${id}@example.com` })
		.run();
}

function createFeed(id = 'feed-1', autoDoneDays: number | null = 30): void {
	const at = now();
	db.insert(feed)
		.values({
			id,
			userId: 'user-1',
			url: `https://example.com/${id}.xml`,
			title: 'Fixture Feed',
			autoDoneDays,
			createdAt: at,
			updatedAt: at
		})
		.run();
}

function createItem(id: string, enteredInboxAt = now()): void {
	db.insert(item)
		.values({
			id,
			userId: 'user-1',
			url: `https://example.com/${id}`,
			normalizedUrl: `https://example.com/${id}`,
			feedId: 'feed-1',
			title: id,
			enteredInboxAt,
			extractStatus: 'ok',
			createdAt: now(),
			updatedAt: now()
		})
		.run();
}

beforeEach(() => {
	db.delete(itemContent).run();
	db.delete(item).run();
	db.delete(feed).run();
	db.delete(undo).run();
	db.delete(user).run();
	createUser();
});

describe('undo', () => {
	it('restores the stored content of items deleted by an unsubscribe', () => {
		createFeed();
		createItem('kept');
		db.insert(itemContent)
			.values({
				itemId: 'kept',
				html: '<p>Feed summary body.</p>',
				text: 'Feed summary body.',
				extractor: 'feed@1',
				extractedAt: now()
			})
			.run();

		const removed = unsubscribeFeed('user-1', 'feed-1');
		expect(removed?.removed).toBe(1);

		const outcome = undoLast('user-1', removed!.undoToken);

		expect(outcome.restored).toBeGreaterThan(0);
		expect(outcome.reextract).toEqual([]);
		const restored = getReaderItem('user-1', 'kept');
		expect(restored?.content?.text).toBe('Feed summary body.');
		expect(restored?.extractStatus).toBe('ok');
	});

	it('keeps a partly read item, detaching it instead of deleting it', () => {
		createFeed();
		createItem('started');
		db.update(item).set({ progress: 0.5 }).where(eq(item.id, 'started')).run();

		const removed = unsubscribeFeed('user-1', 'feed-1');
		expect(removed?.removed).toBe(0);
		expect(removed?.kept).toBe(1);

		const kept = db.select().from(item).where(eq(item.id, 'started')).get();
		expect(kept).toBeTruthy();
		expect(kept?.feedId).toBeNull();
	});

	it('does not let the daily auto-done pass replace the owner’s undo', () => {
		createFeed();
		createItem('touched');
		createItem('untouched', new Date(now().getTime() - 31 * DAY));

		const action = markDone('user-1', ['touched']);
		expect(action.undoToken).toBeTruthy();

		expect(expireFeedItems()).toBe(1);

		const outcome = undoLast('user-1', action.undoToken!);
		expect(outcome.restored).toBe(1);

		const touched = db.select().from(item).where(eq(item.id, 'touched')).get();
		const untouched = db.select().from(item).where(eq(item.id, 'untouched')).get();
		expect(touched?.state).toBe('inbox');
		expect(untouched?.state).toBe('done');
	});
});
