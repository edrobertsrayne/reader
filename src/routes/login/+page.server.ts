import { redirect } from '@sveltejs/kit';
import { safeRedirectTarget } from '#lib/server/redirect.ts';
import { userCount } from '#lib/server/users.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const redirectTo = safeRedirectTarget(url.searchParams.get('redirectTo'));
	if (locals.user) redirect(303, redirectTo);

	return { signUpOpen: userCount() === 0, redirectTo };
};
