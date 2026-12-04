import { listFeedLinks } from '#lib/server/feeds/store.ts';
import { countListItems, listItems, parseListFilter } from '#lib/server/items.ts';
import { getSettings } from '#lib/server/settings.ts';
import { requireUser } from '#lib/server/session.ts';
import type { LayoutServerLoad } from './$types';

/**
 * Besides the settings, the reader layout loads what the tablet split view shows next to the
 * article: the feeds for the rail and the inbox list with its filter counts.
 */
export const load: LayoutServerLoad = ({ url }) => {
	const user = requireUser();
	const filter = parseListFilter(url.searchParams.get('filter'));

	return {
		settings: getSettings(user.id),
		feeds: listFeedLinks(user.id),
		inbox: {
			filter,
			counts: countListItems(user.id, { view: 'inbox' }),
			...listItems(user.id, 'inbox', null, filter)
		}
	};
};
