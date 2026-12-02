import { json } from '@sveltejs/kit';
import {
	getItemById,
	markItemRead,
	markTryHarderPending,
	setItemProgress
} from '#lib/server/items.ts';
import { enqueueTryHarder } from '#lib/server/jobs/extract.ts';
import { tryHarderAvailable } from '#lib/server/playwright.ts';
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

	if (input.action === 'try-harder') {
		const item = getItemById(params.id);
		if (!item || item.userId !== locals.user.id) {
			return json({ message: 'Article not found' }, { status: 404 });
		}
		if (!(await tryHarderAvailable())) {
			return json({ message: 'Try harder is not available on this server.' }, { status: 409 });
		}

		markTryHarderPending(item.id);
		enqueueTryHarder(item.id);
		return json({ ok: true });
	}

	return json({ message: 'Unknown action' }, { status: 400 });
};
