import { fail } from '@sveltejs/kit';
import { listItems } from '#lib/server/items.ts';
import { SaveError, saveArticle } from '#lib/server/save.ts';
import { requireUser } from '#lib/server/session.ts';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ url }) => {
	const user = requireUser();
	return listItems(user.id, 'inbox', url.searchParams.get('cursor'));
};

export const actions = {
	save: async ({ request }) => {
		const user = requireUser();
		const form = await request.formData();
		const value = form.get('url');
		const url = typeof value === 'string' ? value : '';

		if (!url.trim()) return fail(400, { message: 'Enter a URL to save.' });

		try {
			const result = await saveArticle(user.id, url);
			return { ok: true, itemId: result.itemId };
		} catch (error) {
			if (error instanceof SaveError) return fail(error.status, { message: error.message });
			throw error;
		}
	}
} satisfies Actions;
