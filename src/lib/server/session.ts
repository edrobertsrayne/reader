import { redirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';

/** Returns the signed-in user or redirects to the login page. */
export function requireUser() {
	const { locals } = getRequestEvent();
	if (!locals.user) redirect(303, '/login');

	return locals.user;
}
