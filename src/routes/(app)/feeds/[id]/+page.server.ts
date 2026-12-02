import { error } from '@sveltejs/kit';
import { displayTitle, getFeed, listFeedItems } from '#lib/server/feeds/store.ts';
import { requireUser } from '#lib/server/session.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params, url }) => {
	const user = requireUser();
	const feed = getFeed(user.id, params.id);
	if (!feed) error(404, 'Feed not found');

	return {
		feed: {
			id: feed.id,
			title: displayTitle(feed),
			kind: feed.kind,
			customTitle: feed.customTitle,
			siteUrl: feed.siteUrl,
			url: feed.url,
			errorCount: feed.errorCount,
			lastError: feed.lastError,
			autoDoneDays: feed.autoDoneDays,
			lastPolledAt: feed.lastPolledAt,
			faviconUrl: feed.faviconPng ? `/api/feeds/${feed.id}/favicon` : null
		},
		...listFeedItems(user.id, feed.id, url.searchParams.get('cursor'))
	};
};
