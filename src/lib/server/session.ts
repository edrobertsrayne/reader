import { error, redirect } from '@sveltejs/kit';
import { getRequestEvent } from '$app/server';

/** Returns the signed-in user or redirects to the login page. */
export function requireUser() {
	const { locals } = getRequestEvent();
	if (!locals.user) redirect(303, '/login');

	return locals.user;
}

/** The API-run handlers' guard: one 401 shape for every endpoint that needs a session. */
export function requireApiUser() {
	const { locals } = getRequestEvent();
	if (!locals.user) error(401, 'Unauthorized');

	return locals.user;
}
