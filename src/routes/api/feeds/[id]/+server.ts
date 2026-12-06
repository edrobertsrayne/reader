import { json } from '@sveltejs/kit';
import { requireApiUser } from '#lib/server/session.ts';
import {
	displayTitle,
	markAllFeedDone,
	setFeedTitle,
	unsubscribeFeed
} from '#lib/server/feeds/store.ts';
import type { RequestHandler } from './$types';

type Input = { action?: unknown; title?: unknown };

export const POST: RequestHandler = async ({ params, request }) => {
	const user = requireApiUser();

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ message: 'Expected a JSON object' }, { status: 400 });
	}

	const input = (body ?? {}) as Input;

	switch (input.action) {
		case 'rename': {
			const title = typeof input.title === 'string' ? input.title.trim() : '';
			if (!title || title.length > 120) {
				return json({ message: 'Enter a feed name of up to 120 characters.' }, { status: 400 });
			}
			const updated = setFeedTitle(user.id, params.id, title);
			if (!updated) return json({ message: 'Feed not found' }, { status: 404 });
			return json({ ok: true, title: displayTitle(updated) });
		}

		case 'done-all': {
			const result = markAllFeedDone(user.id, params.id);
			if (!result) return json({ message: 'Feed not found' }, { status: 404 });
			return json(result);
		}

		case 'unsubscribe': {
			const result = unsubscribeFeed(user.id, params.id);
			if (!result) return json({ message: 'Feed not found' }, { status: 404 });
			return json({ ok: true, ...result });
		}

		default:
			return json({ message: 'Unknown action' }, { status: 400 });
	}
};
