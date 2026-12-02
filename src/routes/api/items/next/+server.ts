import { json } from '@sveltejs/kit';
import { requireApiUser } from '#lib/server/session.ts';
import { nextInboxItem } from '#lib/server/items.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const user = requireApiUser();

	const after = url.searchParams.get('after') ?? '';
	return json({ item: after ? nextInboxItem(user.id, after) : null });
};
