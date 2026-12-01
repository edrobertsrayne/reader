import { json } from '@sveltejs/kit';
import { markItemRead, setItemProgress } from '#lib/server/items.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ locals, params, request }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ message: 'Expected a JSON object' }, { status: 400 });
	}

	const input = (body ?? {}) as { action?: unknown; progress?: unknown };
	if (input.action === 'read' || input.action === 'unread') {
		markItemRead(locals.user.id, params.id, input.action === 'read');
		return json({ ok: true });
	}
	if (
		input.action === 'progress' &&
		typeof input.progress === 'number' &&
		Number.isFinite(input.progress)
	) {
		setItemProgress(locals.user.id, params.id, input.progress);
		return json({ ok: true });
	}

	return json({ message: 'Unknown action' }, { status: 400 });
};
