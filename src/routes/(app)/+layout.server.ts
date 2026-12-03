import { displayTitle, listFeeds } from '#lib/server/feeds/store.ts';
import { getSettings } from '#lib/server/settings.ts';
import { requireUser } from '#lib/server/session.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = () => {
	const user = requireUser();
	const settings = getSettings(user.id);

	return {
		user: { id: user.id, name: user.name, email: user.email },
		settings,
		feeds: listFeeds(user.id).map((row) => ({
			id: row.id,
			title: displayTitle(row),
			kind: row.kind,
			errorCount: row.errorCount,
			lastError: row.lastError,
			faviconUrl: row.faviconPng ? `/api/feeds/${row.id}/favicon` : null
		}))
	};
};
