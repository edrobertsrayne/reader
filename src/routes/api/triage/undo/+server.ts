import { json } from '@sveltejs/kit';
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

	const restored = undoLast(locals.user.id, token);
	if (restored === 0) {
		return json({ message: 'Nothing to undo' }, { status: 409 });
	}

	return json({ ok: true, restored });
};
