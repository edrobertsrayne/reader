import { redirect } from '@sveltejs/kit';
import type { LayoutServerLoad } from './$types';

/** Pages that render for signed-out visitors instead of bouncing to the login page. */
const PUBLIC_PATHS: Record<string, true> = { '/login': true, '/save': true };

export const load: LayoutServerLoad = ({ locals, url }) => {
	if (!locals.user && !PUBLIC_PATHS[url.pathname]) {
		const target = `${url.pathname}${url.search}`;
		redirect(303, target === '/' ? '/login' : `/login?redirectTo=${encodeURIComponent(target)}`);
	}

	return {};
};
