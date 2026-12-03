import { countFeedInboxItems, listFeedLinks } from '#lib/server/feeds/store.ts';
import { countViewItems } from '#lib/server/items.ts';
import { getSettings } from '#lib/server/settings.ts';
import { requireUser } from '#lib/server/session.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = () => {
	const user = requireUser();
	const settings = getSettings(user.id);

	return {
		user: { name: user.name, email: user.email },
		settings,
		feeds: listFeedLinks(user.id),
		viewCounts: countViewItems(user.id),
		feedCounts: countFeedInboxItems(user.id)
	};
};
