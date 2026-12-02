import { json } from '@sveltejs/kit';
import {
	displayTitle,
	markAllFeedDone,
	setFeedAutoDoneDays,
	setFeedTitle,
	unsubscribeFeed
} from '#lib/server/feeds/store.ts';
import type { RequestHandler } from './$types';

type Input = { action?: unknown; title?: unknown; days?: unknown };

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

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
			const updated = setFeedTitle(locals.user.id, params.id, title);
			if (!updated) return json({ message: 'Feed not found' }, { status: 404 });
			return json({ ok: true, title: displayTitle(updated) });
		}

		case 'auto-done': {
			const days = input.days;
			if (
				days !== null &&
				(typeof days !== 'number' || !Number.isInteger(days) || days < 1 || days > 365)
			) {
				return json(
					{ message: 'Expected a number of days between 1 and 365, or null.' },
					{ status: 400 }
				);
			}
			const updated = setFeedAutoDoneDays(locals.user.id, params.id, days);
			if (!updated) return json({ message: 'Feed not found' }, { status: 404 });
			return json({ ok: true, autoDoneDays: updated.autoDoneDays });
		}

		case 'done-all': {
			const result = markAllFeedDone(locals.user.id, params.id);
			if (!result) return json({ message: 'Feed not found' }, { status: 404 });
			return json(result);
		}

		case 'unsubscribe': {
			const result = unsubscribeFeed(locals.user.id, params.id);
			if (!result) return json({ message: 'Feed not found' }, { status: 404 });
			return json({ ok: true, ...result });
		}

		default:
			return json({ message: 'Unknown action' }, { status: 400 });
	}
};
