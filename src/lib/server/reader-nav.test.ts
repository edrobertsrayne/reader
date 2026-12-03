import { beforeEach, describe, expect, it } from 'vitest';
import { db } from './db/index.ts';
import { item, user } from './db/schema.ts';
import { readerPosition } from './reader-nav.ts';

const AT = new Date('2026-01-01T00:00:00Z').getTime();
const MINUTE = 60_000;

function createUser(id: string): void {
	db.insert(user)
		.values({ id, name: id, email: `${id}@example.com` })
		.run();
}

type Seed = {
	id: string;
	userId?: string;
	enteredInboxAt: number;
	state?: 'inbox' | 'snoozed' | 'done';
};

function createItem(seed: Seed): void {
	const at = new Date(AT);
	db.insert(item)
		.values({
			id: seed.id,
			userId: seed.userId ?? 'user-1',
			url: `https://example.com/${seed.id}`,
			normalizedUrl: `https://example.com/${seed.id}`,
			title: seed.id,
			enteredInboxAt: new Date(seed.enteredInboxAt),
			state: seed.state ?? 'inbox',
			extractStatus: 'ok',
			createdAt: at,
			updatedAt: at
		})
		.run();
}

beforeEach(() => {
	db.delete(item).run();
	db.delete(user).run();
	createUser('user-1');
});

describe('readerPosition', () => {
	it('counts the item in newest-first inbox order', () => {
		createItem({ id: 'oldest', enteredInboxAt: AT });
		createItem({ id: 'middle', enteredInboxAt: AT + MINUTE });
		createItem({ id: 'newest', enteredInboxAt: AT + 2 * MINUTE });

		expect(readerPosition('user-1', 'middle')).toEqual({
			index: 2,
			total: 3,
			prevId: 'newest',
			nextId: 'oldest'
		});
	});

	it('breaks ties by descending id', () => {
		createItem({ id: 'a', enteredInboxAt: AT });
		createItem({ id: 'b', enteredInboxAt: AT });
		createItem({ id: 'c', enteredInboxAt: AT });

		expect(readerPosition('user-1', 'b')).toEqual({
			index: 2,
			total: 3,
			prevId: 'c',
			nextId: 'a'
		});
	});

	it('has no neighbour at either end', () => {
		createItem({ id: 'oldest', enteredInboxAt: AT });
		createItem({ id: 'newest', enteredInboxAt: AT + MINUTE });

		expect(readerPosition('user-1', 'newest')).toMatchObject({
			index: 1,
			prevId: null,
			nextId: 'oldest'
		});
		expect(readerPosition('user-1', 'oldest')).toMatchObject({
			index: 2,
			total: 2,
			prevId: 'newest',
			nextId: null
		});
	});

	it('returns null outside the inbox', () => {
		createItem({ id: 'inbox', enteredInboxAt: AT + MINUTE });
		createItem({ id: 'snoozed', enteredInboxAt: AT, state: 'snoozed' });
		createItem({ id: 'done', enteredInboxAt: AT, state: 'done' });

		expect(readerPosition('user-1', 'snoozed')).toBeNull();
		expect(readerPosition('user-1', 'done')).toBeNull();
		expect(readerPosition('user-1', 'inbox')).toMatchObject({ total: 1 });
	});

	it('ignores other users and unknown items', () => {
		createUser('user-2');
		createItem({ id: 'mine', enteredInboxAt: AT });
		createItem({ id: 'theirs', userId: 'user-2', enteredInboxAt: AT + MINUTE });

		expect(readerPosition('user-1', 'mine')).toMatchObject({ index: 1, total: 1 });
		expect(readerPosition('user-1', 'theirs')).toBeNull();
		expect(readerPosition('user-2', 'theirs')).toMatchObject({ index: 1, total: 1 });
		expect(readerPosition('user-1', 'missing')).toBeNull();
	});
});
