import { json } from '@sveltejs/kit';
import { now } from '#lib/server/clock.ts';
import { getFeedById } from '#lib/server/feeds/store.ts';
import { enqueueExtraction } from '#lib/server/jobs/extract.ts';
import { schedulePoll } from '#lib/server/jobs/schedule.ts';
import { undoLast } from '#lib/server/undo.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

	let token: string | undefined;
	try {
		const body = (await request.json()) as { token?: unknown } | null;
		if (body && typeof body.token === 'string') token = body.token;
	} catch {
		// The shortcut sends no body at all; the latest snapshot is used.
	}

	const { restored, reextract, feedIds } = undoLast(locals.user.id, token);
	if (restored === 0) {
		return json({ message: 'Nothing to undo' }, { status: 409 });
	}

	for (const feedId of feedIds) {
		const feed = getFeedById(feedId);
		if (feed) schedulePoll(feedId, feed.nextPollAt ?? now());
	}
	for (const itemId of reextract) enqueueExtraction(itemId);

	return json({ ok: true, restored });
};
