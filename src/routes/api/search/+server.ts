import { json } from '@sveltejs/kit';
import { requireApiUser } from '#lib/server/session.ts';
import { searchItems } from '#lib/server/search.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const user = requireApiUser();

	return json(
		searchItems(user.id, url.searchParams.get('q') ?? '', url.searchParams.get('cursor'))
	);
};
