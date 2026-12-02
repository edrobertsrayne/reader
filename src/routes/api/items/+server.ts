import { json } from '@sveltejs/kit';
import { listItems, parseListView } from '#lib/server/items.ts';
import { listFeedItems } from '#lib/server/feeds/store.ts';
import { SaveError, saveArticle } from '#lib/server/save.ts';
import type { RequestHandler } from './$types';

function signedInUser(locals: App.Locals) {
	if (!locals.user) return null;
	return locals.user;
}

export const GET: RequestHandler = ({ locals, url }) => {
	const user = signedInUser(locals);
	if (!user) return json({ message: 'Unauthorized' }, { status: 401 });

	const feedId = url.searchParams.get('feedId');
	if (feedId) return json(listFeedItems(user.id, feedId, url.searchParams.get('cursor')));

	const view = parseListView(url.searchParams.get('view'));
	return json(listItems(user.id, view, url.searchParams.get('cursor')));
};

/** Saves an article by URL. The save dialog uses the form action; tests and the bookmarklet use this. */
export const POST: RequestHandler = async ({ locals, request }) => {
	const user = signedInUser(locals);
	if (!user) return json({ message: 'Unauthorized' }, { status: 401 });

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
