import { json } from '@sveltejs/kit';
import { searchItems } from '#lib/server/search.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, url }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

	return json(
		searchItems(locals.user.id, url.searchParams.get('q') ?? '', url.searchParams.get('cursor'))
	);
};
