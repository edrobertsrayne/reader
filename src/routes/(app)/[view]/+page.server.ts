import { error } from '@sveltejs/kit';
import { listItems, type ListView } from '#lib/server/items.ts';
import { requireUser } from '#lib/server/session.ts';
import type { PageServerLoad } from './$types';

const VIEWS = ['saved', 'done', 'pinned', 'all'] as const;

export const load: PageServerLoad = ({ params, url }) => {
	if (!VIEWS.includes(params.view as (typeof VIEWS)[number])) error(404, 'Not found');

	const user = requireUser();
	const view = params.view as ListView;
	return { view, ...listItems(user.id, view, url.searchParams.get('cursor')) };
};
