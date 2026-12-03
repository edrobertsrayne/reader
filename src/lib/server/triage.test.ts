import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { now, resetClock } from './clock.ts';
import { db } from './db/index.ts';
import { feed, item, itemContent, undo, user } from './db/schema.ts';
import { expireFeedItems } from './feeds/store.ts';
import { markDone, moveToInbox, snooze } from './triage.ts';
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

type ItemSeed = {
	readAt?: Date | null;
	progress?: number;
	feedId?: string | null;
	enteredInboxAt?: Date;
};

function createItem(id: string, seed: ItemSeed = {}): void {
	const at = now();
	db.insert(item)
		.values({
			id,
			userId: 'user-1',
			url: `https://example.com/${id}`,
			normalizedUrl: `https://example.com/${id}`,
			feedId: seed.feedId === undefined ? 'feed-1' : seed.feedId,
			title: id,
			readAt: seed.readAt ?? null,
			progress: seed.progress ?? 0,
			enteredInboxAt: seed.enteredInboxAt ?? at,
			extractStatus: 'ok',
			createdAt: at,
			updatedAt: at
		})
		.run();
}

function readItem(id: string): typeof item.$inferSelect | undefined {
	return db.select().from(item).where(eq(item.id, id)).get();
}

beforeEach(() => {
	db.delete(itemContent).run();
	db.delete(item).run();
	db.delete(feed).run();
	db.delete(undo).run();
	db.delete(user).run();
	createUser();
});

afterEach(() => {
	resetClock();
});

describe('markDone', () => {
	it('marks a previously unread item read at the time it was done', () => {
		createItem('unread');

		const before = now().getTime();
		markDone('user-1', ['unread']);
		const after = now().getTime();

		const row = readItem('unread');
		expect(row?.state).toBe('done');
		expect(row?.readAt?.getTime()).toBeGreaterThanOrEqual(before);
		expect(row?.readAt?.getTime()).toBeLessThanOrEqual(after);
	});
	it('keeps each row’s earlier read time instead of overwriting it', () => {
		const earlier = new Date(now().getTime() - DAY);
		createItem('already-read', { readAt: earlier });
		createItem('unread');

		markDone('user-1', ['already-read', 'unread']);

		const before = now().getTime();
		expect(readItem('already-read')?.readAt?.getTime()).toBe(earlier.getTime());
		expect(readItem('unread')?.readAt?.getTime()).toBeLessThanOrEqual(before);
		expect(readItem('unread')?.readAt).not.toBeNull();
	});

	it('leaves readAt alone for automatic done', () => {
		createItem('auto');

		markDone('user-1', ['auto'], 'auto', { recordUndo: false });

		const row = readItem('auto');
		expect(row?.state).toBe('done');
		expect(row?.doneReason).toBe('auto');
		expect(row?.readAt).toBeNull();
	});

	it('leaves readAt alone when the auto-done pass expires an old untouched item', () => {
		createFeed();
		createItem('old', { enteredInboxAt: new Date(now().getTime() - 31 * DAY) });

		expect(expireFeedItems()).toBe(1);

		const row = readItem('old');
		expect(row?.state).toBe('done');
		expect(row?.doneReason).toBe('auto');
		expect(row?.readAt).toBeNull();
	});

	it('does not auto-done an old item the owner started reading', () => {
		createFeed();
		createItem('started', {
			enteredInboxAt: new Date(now().getTime() - 31 * DAY),
			progress: 0.4
		});

		expect(expireFeedItems()).toBe(0);
		expect(readItem('started')?.state).toBe('inbox');
	});
});

describe('actions that leave readAt alone', () => {
	it('keeps readAt null through moveToInbox and snooze', () => {
		createItem('a');
		createItem('b');

		moveToInbox('user-1', ['a']);
		snooze('user-1', ['b'], new Date(now().getTime() + DAY));

		expect(readItem('a')?.readAt).toBeNull();
		expect(readItem('b')?.readAt).toBeNull();
	});

	it('keeps an existing readAt through moveToInbox and snooze', () => {
		const earlier = new Date(now().getTime() - DAY);
		createItem('a', { readAt: earlier });
		createItem('b', { readAt: earlier });

		moveToInbox('user-1', ['a']);
		snooze('user-1', ['b'], new Date(now().getTime() + DAY));

		expect(readItem('a')?.readAt?.getTime()).toBe(earlier.getTime());
		expect(readItem('b')?.readAt?.getTime()).toBe(earlier.getTime());
	});
});

describe('undo of a manual done', () => {
	it('puts a previously unread item back in the inbox with readAt null', () => {
		createItem('unread');

		const action = markDone('user-1', ['unread']);
		expect(action.undoToken).toBeTruthy();

		undoLast('user-1', action.undoToken!);

		const row = readItem('unread');
		expect(row?.state).toBe('inbox');
		expect(row?.readAt).toBeNull();
	});

	it('restores the read time an already-read item had before it was done', () => {
		const earlier = new Date(now().getTime() - DAY);
		createItem('read', { readAt: earlier });

		const action = markDone('user-1', ['read']);
		undoLast('user-1', action.undoToken!);

		expect(readItem('read')?.readAt?.getTime()).toBe(earlier.getTime());
	});

	it('undoes a snapshot recorded before readAt was part of it without touching readAt', () => {
		const earlier = new Date(now().getTime() - DAY);
		createItem('legacy', { readAt: earlier });

		const at = now();
		db.insert(undo)
			.values({
				userId: 'user-1',
				token: 'legacy-token',
				rows: [
					{
						kind: 'item',
						id: 'legacy',
						state: 'inbox',
						snoozeUntil: null,
						doneReason: null,
						doneAt: null,
						enteredInboxAt: at.getTime(),
						pinned: false
					}
				],
				createdAt: at,
				expiresAt: new Date(at.getTime() + 60_000)
			})
			.run();

		const outcome = undoLast('user-1', 'legacy-token');

		expect(outcome.restored).toBe(1);
		expect(readItem('legacy')?.readAt?.getTime()).toBe(earlier.getTime());
	});
});
