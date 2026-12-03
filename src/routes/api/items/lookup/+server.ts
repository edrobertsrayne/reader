import { json } from '@sveltejs/kit';
import { tryNormalizeUrl } from '#lib/url.ts';
import { detectFeed } from '#lib/server/feeds/discover.ts';
import { isSubscribedToFeed } from '#lib/server/feeds/store.ts';
import { isUrlSaved } from '#lib/server/items.ts';
import { requireApiUser } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/**
 * Read-only: tells the clipboard prompt whether this URL is already in the inbox, and whether it
 * is or advertises a feed. Feed detection is best effort: any failure still answers with the
 * page-only shape so the prompt never breaks.
 */
export const GET: RequestHandler = async ({ url }) => {
	const user = requireApiUser();

	const normalized = tryNormalizeUrl(url.searchParams.get('url') ?? '');
	if (!normalized)
		return json({ message: 'A valid http or https URL is required.' }, { status: 400 });

	if (isUrlSaved(user.id, normalized)) return json({ saved: true });

	try {
		const detected = await detectFeed(normalized);
		if (!detected) return json({ saved: false, feed: null, isFeed: false });

		const isFeed = detected.kind === 'self';
		const feed = isSubscribedToFeed(user.id, detected.url)
			? null
			: { url: detected.url, title: detected.title };

		return json({ saved: false, feed, isFeed });
	} catch {
		return json({ saved: false, feed: null, isFeed: false });
	}
};
