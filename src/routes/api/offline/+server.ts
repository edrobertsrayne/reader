import { error, json } from '@sveltejs/kit';
import { getSettings } from '#lib/server/settings.ts';
import { getOfflineArticles, listOfflineVersions } from '#lib/server/offline.ts';
import { requireApiUser } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/** One request may ask for at most fifty article bodies, matching the sync's batch size. */
const MAX_IDS = 50;

const headers = { 'cache-control': 'no-store' };

/**
 * Read-only feed for the offline cache. Without `?ids` it returns the typography and one entry per
 * cacheable saved article; with `?ids=a,b` it returns those article bodies. SQLite only.
 */
export const GET: RequestHandler = ({ url }) => {
	const user = requireApiUser();
	const raw = url.searchParams.get('ids');

	if (raw === null) {
		return json(
			{ typography: getSettings(user.id).typography, items: listOfflineVersions(user.id) },
			{ headers }
		);
	}

	const ids = [
		...new Set(
			raw
				.split(',')
				.map((id) => id.trim())
				.filter(Boolean)
		)
	];
	if (ids.length > MAX_IDS) error(400, `At most ${MAX_IDS} ids per request`);

	return json({ articles: getOfflineArticles(user.id, ids) }, { headers });
};
