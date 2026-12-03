import { json } from '@sveltejs/kit';
import { isPdfExtractor } from '#lib/extractors.ts';
import { hasOriginal } from '#lib/format.ts';
import { requireApiUser } from '#lib/server/session.ts';
import {
	getItemById,
	getReaderItem,
	markItemRead,
	markTryHarderPending,
	setItemProgress
} from '#lib/server/items.ts';
import { PDF_TRY_HARDER_HINT, enqueueTryHarder } from '#lib/server/jobs/extract.ts';
import { tryHarderAvailable } from '#lib/server/playwright.ts';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = async ({ params, request }) => {
	const user = requireApiUser();

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ message: 'Expected a JSON object' }, { status: 400 });
	}

	const input = (body ?? {}) as { action?: unknown; progress?: unknown };
	if (input.action === 'read' || input.action === 'unread') {
		markItemRead(user.id, params.id, input.action === 'read');
		return json({ ok: true });
	}
	if (
		input.action === 'progress' &&
		typeof input.progress === 'number' &&
		Number.isFinite(input.progress)
	) {
		setItemProgress(user.id, params.id, input.progress);
		return json({ ok: true });
	}

	if (input.action === 'try-harder') {
		const item = getItemById(params.id);
		if (!item || item.userId !== user.id) {
			return json({ message: 'Article not found' }, { status: 404 });
		}
		if (!hasOriginal(item.url)) {
			return json({ message: 'There is no page to render for this item.' }, { status: 409 });
		}
		if (isPdfExtractor(getReaderItem(user.id, item.id)?.content?.extractor)) {
			return json({ message: PDF_TRY_HARDER_HINT }, { status: 409 });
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
