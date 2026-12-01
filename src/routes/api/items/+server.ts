import { json } from '@sveltejs/kit';
import { listInbox } from '#lib/server/items.ts';
import type { RequestHandler } from './$types';

function signedInUser(locals: App.Locals) {
	if (!locals.user) return null;
	return locals.user;
}

export const GET: RequestHandler = ({ locals, url }) => {
	const user = signedInUser(locals);
	if (!user) return json({ message: 'Unauthorized' }, { status: 401 });

	return json(listInbox(user.id, url.searchParams.get('cursor')));
};
