import { json } from '@sveltejs/kit';
import { requireApiUser } from '#lib/server/session.ts';
import { listItems, parseListFilter, parseListView } from '#lib/server/items.ts';
import { listFeedItems } from '#lib/server/feeds/store.ts';
import { SaveError, saveArticle } from '#lib/server/save.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const user = requireApiUser();

	const feedId = url.searchParams.get('feedId');
	if (feedId) return json(listFeedItems(user.id, feedId, url.searchParams.get('cursor')));

	const view = parseListView(url.searchParams.get('view'));
	const filter = parseListFilter(url.searchParams.get('filter'));
	return json(listItems(user.id, view, url.searchParams.get('cursor'), filter));
};

/** Saves an article by URL. The save dialog uses the form action; tests and the bookmarklet use this. */
export const POST: RequestHandler = async ({ request }) => {
	const user = requireApiUser();

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ message: 'Expected a JSON object' }, { status: 400 });
	}

	const input = (body ?? {}) as { url?: unknown };
	if (typeof input.url !== 'string' || !input.url.trim()) {
		return json({ message: 'Enter a URL to save.' }, { status: 400 });
	}

	try {
		const saved = await saveArticle(user.id, input.url);
		return json({ itemId: saved.itemId, created: saved.created });
	} catch (error) {
		if (error instanceof SaveError) {
			return json({ message: error.message }, { status: error.status });
		}
		throw error;
	}
};
