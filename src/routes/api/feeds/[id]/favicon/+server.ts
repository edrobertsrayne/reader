import { getFeedFavicon } from '#lib/server/feeds/store.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals, params }) => {
	if (!locals.user) return new Response(null, { status: 401 });

	const png = getFeedFavicon(locals.user.id, params.id);
	if (!png) return new Response(null, { status: 404 });

	return new Response(new Uint8Array(png), {
		headers: {
			'content-type': 'image/png',
			'cache-control': 'private, max-age=86400',
			'content-length': String(png.length)
		}
	});
};
