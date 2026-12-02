import { error, json } from '@sveltejs/kit';
import { unblockSenderOf } from '#lib/server/email/messages.ts';
import { requireApiUser } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/** Lifts the block behind a dropped message and queues that sender's dropped mail again. */
export const POST: RequestHandler = async ({ request }) => {
	const user = requireApiUser();

	const body = (await request.json().catch(() => null)) as { messageId?: unknown } | null;
	if (typeof body?.messageId !== 'string') error(400, 'Expected a messageId');
	if (!unblockSenderOf(user.id, body.messageId)) error(404, 'That message is not blocked');

	return json({ ok: true });
};
