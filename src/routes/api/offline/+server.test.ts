import { beforeEach, describe, expect, it, vi } from 'vitest';
import { now } from '#lib/server/clock.ts';
import { db } from '#lib/server/db/index.ts';
import { defaultTypography, item, itemContent, user } from '#lib/server/db/schema.ts';
import { GET } from './+server.ts';

// `requireApiUser` reads the request event, which does not exist in a unit test. The rest of the
// route runs for real against the in-memory database.
const { state } = vi.hoisted(() => {
	const state: { user: { id: string } | null } = { user: { id: 'user-1' } };
	return { state };
});
vi.mock('#lib/server/session.ts', () => ({
	requireApiUser: () => {
		if (!state.user) throw Object.assign(new Error('Unauthorized'), { status: 401 });
		return state.user;
	}
}));

function get(query = ''): Response | Promise<Response> {
	return GET({ url: new URL(`http://localhost/api/offline${query}`) } as never);
}

/** The status of an `error()` thrown by the handler. */
function thrownStatus(run: () => unknown): number | undefined {
	try {
		run();
	} catch (error) {
		return (error as { status?: number }).status;
	}
	return undefined;
}

function seedItem(id: string, userId = 'user-1', savedAt: Date | null = now()): void {
	const at = now();
	db.insert(item)
		.values({
			id,
			userId,
			url: `https://example.com/${id}`,
			normalizedUrl: `https://example.com/${id}`,
			title: `Article ${id}`,
			savedAt,
			enteredInboxAt: at,
			extractStatus: 'ok',
			createdAt: at,
			updatedAt: at
		})
		.run();
	db.insert(itemContent)
		.values({
			itemId: id,
			html: `<p>Body of ${id}</p>`,
			text: `Body of ${id}`,
			extractor: 'readability@1.0.0',
			extractedAt: at
		})
		.run();
}

beforeEach(() => {
	state.user = { id: 'user-1' };
	db.delete(item).run();
	db.delete(user).run();
	db.insert(user).values({ id: 'user-1', name: 'Owner', email: 'owner@example.com' }).run();
	db.insert(user).values({ id: 'user-2', name: 'Other', email: 'other@example.com' }).run();
});

describe('GET /api/offline', () => {
	it('requires a signed-in user', () => {
		state.user = null;

		expect(thrownStatus(() => get())).toBe(401);
	});

	it('lists the version manifest and the typography without an ids parameter', async () => {
		seedItem('a');
		seedItem('b');
		seedItem('unsaved', 'user-1', null);
		seedItem('theirs', 'user-2');

		const response = await get();
		const body = (await response.json()) as {
			typography: unknown;
			items: { id: string; version: number }[];
		};

		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(body.typography).toEqual(defaultTypography);
		expect(body.items.map((entry) => entry.id).sort()).toEqual(['a', 'b']);
		expect(body.items[0].version).toBeTypeOf('number');
	});

	it('returns full articles only for the caller’s saved ids', async () => {
		seedItem('a');
		seedItem('b');
		seedItem('theirs', 'user-2');

		const response = await get('?ids=a,theirs,missing');
		const body = (await response.json()) as { articles: { id: string; html: string }[] };

		expect(response.status).toBe(200);
		expect(response.headers.get('cache-control')).toBe('no-store');
		expect(body.articles.map((article) => article.id)).toEqual(['a']);
		expect(body.articles[0].html).toBe('<p>Body of a</p>');
	});

	it('rejects more than fifty ids', () => {
		const ids = Array.from({ length: 51 }, (_, index) => `id-${index}`);

		expect(thrownStatus(() => get(`?ids=${ids.join(',')}`))).toBe(400);
	});

	it('rejects more than fifty distinct ids even with duplicates', () => {
		const ids = Array.from({ length: 51 }, (_, index) => `id-${index}`);

		expect(thrownStatus(() => get(`?ids=${[...ids, ...ids].join(',')}`))).toBe(400);
	});
});
