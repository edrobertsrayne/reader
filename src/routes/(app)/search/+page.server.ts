import { searchItems } from '#lib/server/search.ts';
import { requireUser } from '#lib/server/session.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const user = requireUser();
	const query = url.searchParams.get('q') ?? '';

	return {
		...searchItems(user.id, query, url.searchParams.get('cursor'))
	};
};
