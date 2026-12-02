import { json } from '@sveltejs/kit';
import { normalizeUrl } from '#lib/url.ts';
import { discoverFeeds } from '#lib/server/feeds/discover.ts';
import { FeedError } from '#lib/server/feeds/errors.ts';
import { displayTitle, subscribeToFeed } from '#lib/server/feeds/store.ts';
import type { RequestHandler } from './$types';

type Input = { url?: unknown; feedUrl?: unknown };

function errorResponse(error: unknown) {
	if (error instanceof FeedError) return json({ message: error.message }, { status: error.status });
	throw error;
}

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ message: 'Expected a JSON object' }, { status: 400 });
	}

	const input = (body ?? {}) as Input;
	const feedUrl = typeof input.feedUrl === 'string' ? input.feedUrl.trim() : '';
	const url = typeof input.url === 'string' ? input.url.trim() : '';
	if (!feedUrl && !url) return json({ message: 'Enter a feed or site URL.' }, { status: 400 });

	try {
		if (feedUrl) {
			const result = await subscribeToFeed(locals.user.id, feedUrl, null);
			if (result.status === 'duplicate') {
				return json({ status: 'duplicate', title: displayTitle(result.feed), id: result.feed.id });
			}
			return json({
				status: 'subscribed',
				feed: { id: result.feed.id, title: displayTitle(result.feed) },
				imported: result.imported
			});
		}

		const choices = await discoverFeeds(url);
		if (choices.length === 0) {
			return json({ message: 'Could not find a feed at that address.' }, { status: 400 });
		}
		if (choices.length > 1) {
			return json({ status: 'choices', choices });
		}

		let hint: string | null = null;
		try {
			hint = normalizeUrl(url);
		} catch {
			hint = null;
		}

		const result = await subscribeToFeed(locals.user.id, choices[0].url, hint);
		if (result.status === 'duplicate') {
			return json({ status: 'duplicate', title: displayTitle(result.feed), id: result.feed.id });
		}
		return json({
			status: 'subscribed',
			feed: { id: result.feed.id, title: displayTitle(result.feed) },
			imported: result.imported
		});
	} catch (error) {
		return errorResponse(error);
	}
};
