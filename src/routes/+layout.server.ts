import { redirect } from '@sveltejs/kit';
import { getSettings } from '#lib/server/settings.ts';
import { THEME_COOKIE } from '#lib/theme.ts';
import type { LayoutServerLoad } from './$types';

/** Pages that render for signed-out visitors instead of bouncing to the login page. */
const PUBLIC_PATHS: Record<string, true> = { '/login': true, '/save': true, '/offline': true };

const ONE_YEAR = 60 * 60 * 24 * 365;

export const load: LayoutServerLoad = ({ locals, cookies, url }) => {
	if (!locals.user && !PUBLIC_PATHS[url.pathname]) {
		const target = `${url.pathname}${url.search}`;
		redirect(303, target === '/' ? '/login' : `/login?redirectTo=${encodeURIComponent(target)}`);
	}

	// The head script reads this cookie before hydration. Syncing it here means any first page on a
	// new device (including a reader link) renders with the server-side theme instead of a flash.
	if (locals.user) {
		const settings = getSettings(locals.user.id);
		if (cookies.get(THEME_COOKIE) !== settings.theme) {
			cookies.set(THEME_COOKIE, settings.theme, {
				path: '/',
				maxAge: ONE_YEAR,
				httpOnly: false,
				sameSite: 'lax',
				secure: url.protocol === 'https:'
			});
		}
	}

	return {};
};
