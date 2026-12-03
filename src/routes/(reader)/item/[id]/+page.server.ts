import { error } from '@sveltejs/kit';
import { headingsFromHtml } from '#lib/headings.ts';
import { displayTitle, getFeed } from '#lib/server/feeds/store.ts';
import { getReaderItem } from '#lib/server/items.ts';
import { tryHarderAvailable } from '#lib/server/playwright.ts';
import { readerPosition } from '#lib/server/reader-nav.ts';
import { requireUser } from '#lib/server/session.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ params }) => {
	const user = requireUser();
	const item = getReaderItem(user.id, params.id);
	if (!item) error(404, 'Article not found');

	// Kept items outlive their feed, so a missing row is normal after an unsubscribe.
	const feedRow = item.feedId ? getFeed(user.id, item.feedId) : null;

	return {
		item,
		feed: feedRow ? { id: feedRow.id, title: displayTitle(feedRow), kind: feedRow.kind } : null,
		position: readerPosition(user.id, item.id),
		headings: item.content ? headingsFromHtml(item.content.html) : [],
		tryHarder: await tryHarderAvailable()
	};
};
