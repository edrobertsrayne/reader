import { displayTitle, listFeeds } from '#lib/server/feeds/store.ts';
import { getSettings } from '#lib/server/settings.ts';
import { requireUser } from '#lib/server/session.ts';
import { THEME_COOKIE } from '#lib/theme.ts';
import type { LayoutServerLoad } from './$types';

const ONE_YEAR = 60 * 60 * 24 * 365;

export const load: LayoutServerLoad = ({ cookies, url }) => {
	const user = requireUser();
	const settings = getSettings(user.id);

	// Keep the cookie the head script reads in step with the server-side setting.
	if (cookies.get(THEME_COOKIE) !== settings.theme) {
		cookies.set(THEME_COOKIE, settings.theme, {
			path: '/',
			maxAge: ONE_YEAR,
			httpOnly: false,
			sameSite: 'lax',
			secure: url.protocol === 'https:'
		});
	}

	return {
		user: { name: user.name, email: user.email },
		settings,
		feeds: listFeeds(user.id).map((row) => ({
			id: row.id,
			title: displayTitle(row),
			errorCount: row.errorCount,
			lastError: row.lastError,
			faviconUrl: row.faviconPng ? `/api/feeds/${row.id}/favicon` : null
		}))
	};
};
