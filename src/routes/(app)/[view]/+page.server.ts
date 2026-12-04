import { error } from '@sveltejs/kit';
import { countListItems, listItems, parseListFilter, type ListView } from '#lib/server/items.ts';
import { requireUser } from '#lib/server/session.ts';
import type { PageServerLoad } from './$types';

const VIEWS = ['saved', 'done', 'pinned', 'all'] as const;

export const load: PageServerLoad = ({ params, url }) => {
	if (!VIEWS.includes(params.view as (typeof VIEWS)[number])) error(404, 'Not found');

	const user = requireUser();
	const view = params.view as ListView;
	const filter = parseListFilter(url.searchParams.get('filter'));

	return {
		view,
		filter,
		counts: countListItems(user.id, { view }),
		...listItems(user.id, view, url.searchParams.get('cursor'), filter)
	};
};
