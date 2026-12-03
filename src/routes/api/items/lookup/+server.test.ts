import { beforeEach, describe, expect, it, vi } from 'vitest';
import { now } from '#lib/server/clock.ts';
import { db } from '#lib/server/db/index.ts';
import { item, user } from '#lib/server/db/schema.ts';
import { GET } from './+server.ts';

// `requireApiUser` redirects/401s through the request event, which does not exist in a unit test.
// Everything else in the route runs for real against the in-memory database.
const { currentUser } = vi.hoisted(() => ({ currentUser: { id: 'user-1' } }));
vi.mock('#lib/server/session.ts', () => ({ requireApiUser: () => currentUser }));

function lookup(query: string): Response | Promise<Response> {
	return GET({ url: new URL(`http://localhost/api/items/lookup${query}`) } as never);
}

beforeEach(() => {
	db.delete(item).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
});

describe('GET /api/items/lookup', () => {
	it('rejects a missing or invalid url', async () => {
		let response = await lookup('');
		expect(response.status).toBe(400);
		expect(await response.json()).toHaveProperty('message');

		response = await lookup(`?url=${encodeURIComponent('ftp://x.com/a')}`);
		expect(response.status).toBe(400);
	});

	it('answers whether the url is already saved', async () => {
		const at = now();
		db.insert(item)
			.values({
				id: 'saved',
				userId: 'user-1',
				url: 'https://example.com/saved',
				normalizedUrl: 'https://example.com/saved',
				savedAt: at,
				enteredInboxAt: at,
				createdAt: at,
				updatedAt: at
			})
			.run();

		let response = await lookup(`?url=${encodeURIComponent('https://example.com/saved')}`);
		expect(response.status).toBe(200);
		expect(await response.json()).toEqual({ saved: true });

		response = await lookup(`?url=${encodeURIComponent('https://example.com/other')}`);
		expect(await response.json()).toEqual({ saved: false });
	});
});
