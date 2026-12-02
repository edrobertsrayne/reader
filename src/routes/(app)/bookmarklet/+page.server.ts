import { ORIGIN } from '$app/env/private';
import { bookmarkletSource } from '#lib/bookmarklet.ts';
import { requireUser } from '#lib/server/session.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	requireUser();
	return { code: bookmarkletSource(ORIGIN) };
};
