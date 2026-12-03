import { json } from '@sveltejs/kit';
import { tryNormalizeUrl } from '#lib/url.ts';
import { isUrlSaved } from '#lib/server/items.ts';
import { requireApiUser } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/** Read-only: tells the clipboard prompt whether this URL is already in the inbox. */
export const GET: RequestHandler = ({ url }) => {
	const user = requireApiUser();

	const normalized = tryNormalizeUrl(url.searchParams.get('url') ?? '');
	if (!normalized)
		return json({ message: 'A valid http or https URL is required.' }, { status: 400 });

	return json({ saved: isUrlSaved(user.id, normalized) });
};
