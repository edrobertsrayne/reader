import { json } from '@sveltejs/kit';
import { nextInboxItem } from '#lib/server/items.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, url }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

	const after = url.searchParams.get('after') ?? '';
	return json({ item: after ? nextInboxItem(locals.user.id, after) : null });
};
