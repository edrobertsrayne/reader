import { json } from '@sveltejs/kit';
import { requireApiUser } from '#lib/server/session.ts';
import { inArray } from 'drizzle-orm';
import { TEST_CLOCK } from '$app/env/private';
import type { RequestHandler } from './$types';

/**
 * Test-only isolation for the feed suite. Guarded by the static TEST_CLOCK flag, so production
 * builds answer 404 and never import the database code below into their handler.
 */
export const POST: RequestHandler = async () => {
	if (!TEST_CLOCK) return new Response(null, { status: 404 });
	requireApiUser();

	const { db } = await import('#lib/server/db/index.ts');
	const { feed, item, job, undo } = await import('#lib/server/db/schema.ts');

	const removedItems = db.delete(item).run();
	db.delete(feed).run();
	db.delete(job)
		.where(inArray(job.kind, ['poll_feed', 'expire_inbound_raw', 'extract', 'import_opml']))
		.run();
	db.delete(undo).run();

	return json({ ok: true, removedItems: removedItems.changes });
};
