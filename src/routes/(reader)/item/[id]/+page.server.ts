import { error } from '@sveltejs/kit';
import { headingsFromHtml } from '#lib/headings.ts';
import { getReaderItem } from '#lib/server/items.ts';
import { requireUser } from '#lib/server/session.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ params }) => {
	const user = requireUser();
	const item = getReaderItem(user.id, params.id);
	if (!item) error(404, 'Article not found');

	return {
		item,
		headings: item.content ? headingsFromHtml(item.content.html) : []
	};
};
