import { redirect } from '@sveltejs/kit';
import { userCount } from '#lib/server/users.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	if (locals.user) redirect(303, '/');

	return { signUpOpen: userCount() === 0 };
};
