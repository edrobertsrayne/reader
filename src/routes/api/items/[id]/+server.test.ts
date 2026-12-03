import { beforeEach, describe, expect, it, vi } from 'vitest';
import { now } from '#lib/server/clock.ts';
import { db } from '#lib/server/db/index.ts';
import { item, itemContent, user } from '#lib/server/db/schema.ts';
import { DELETE } from './+server.ts';

// `requireApiUser` reads the request event, which does not exist in a unit test. The route's own
// authorization and database work run for real against the in-memory database.
const { currentUser } = vi.hoisted(() => ({ currentUser: { id: 'user-1' } }));
vi.mock('#lib/server/session.ts', () => ({ requireApiUser: () => currentUser }));

function del(id: string): Response | Promise<Response> {
	return DELETE({ params: { id } } as never);
}

function createItem(id: string, userId: string): void {
	const at = now();
	db.insert(item)
		.values({
			id,
			userId,
			url: `https://example.com/${id}`,
			normalizedUrl: `https://example.com/${id}`,
			title: id,
			enteredInboxAt: at,
			createdAt: at,
			updatedAt: at
		})
		.run();
	db.insert(itemContent)
		.values({
			itemId: id,
			html: '<p>Body</p>',
			text: 'Body',
			extractor: 'test@1',
			extractedAt: at
		})
		.run();
}

function countItems(id: string): number {
	return (
		db.$client.prepare('SELECT count(*) AS n FROM item WHERE id = ?').get(id) as { n: number }
	).n;
}

beforeEach(() => {
	currentUser.id = 'user-1';
	db.delete(itemContent).run();
	db.delete(item).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
	db.insert(user).values({ id: 'user-2', name: 'Other', email: 'other@example.com' }).run();
});

describe('DELETE /api/items/[id]', () => {
	it('deletes the owner’s item and answers 200 with no undo token', async () => {
		createItem('mine', 'user-1');

		const response = await del('mine');
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ ok: true });
		expect(countItems('mine')).toBe(0);
	});

	it("answers 404 for another user's item and leaves it untouched", async () => {
		createItem('theirs', 'user-2');

		const response = await del('theirs');
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ message: 'Article not found' });
		expect(countItems('theirs')).toBe(1);
	});

	it('answers 404 for a missing id', async () => {
		const response = await del('missing');
		expect(response.status).toBe(404);
		expect(await response.json()).toEqual({ message: 'Article not found' });
	});
});
