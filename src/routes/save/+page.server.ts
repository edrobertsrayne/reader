import { userCount } from '#lib/server/users.ts';
import { SaveError, saveArticle } from '#lib/server/save.ts';
import type { PageServerLoad } from './$types';

export type SaveState =
	| { status: 'saved' | 'existing'; itemId: string; title: string | null }
	| { status: 'error'; message: string };

/**
 * The bookmarklet's landing page. A signed-in visitor saves immediately (GET is acceptable here
 * because saving is idempotent and the request is a top-level navigation carrying the Lax session
 * cookie); a signed-out visitor gets the login form on the same URL.
 */
export const load: PageServerLoad = async ({ locals, url, setHeaders }) => {
	setHeaders({ 'cache-control': 'no-store' });

	const target = (url.searchParams.get('url') ?? '').trim();
	const redirectTo = `${url.pathname}${url.search}`;

	if (!locals.user) {
		return {
			signedIn: false,
			target,
			redirectTo,
			signUpOpen: userCount() === 0,
			state: null as SaveState | null
		};
	}

	let state: SaveState;
	try {
		const result = await saveArticle(locals.user.id, target);
		state = {
			status: result.created ? 'saved' : 'existing',
			itemId: result.itemId,
			title: result.title
		};
	} catch (error) {
		if (!(error instanceof SaveError)) throw error;
		state = { status: 'error', message: error.message };
	}

	return { signedIn: true, target, redirectTo, signUpOpen: false, state };
};
