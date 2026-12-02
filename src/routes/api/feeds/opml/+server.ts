import { json } from '@sveltejs/kit';
import { FeedError } from '#lib/server/feeds/errors.ts';
import { mapOpml } from '#lib/server/feeds/parse.ts';
import { displayTitle, subscribeToFeed } from '#lib/server/feeds/store.ts';
import type { RequestHandler } from './$types';

const MAX_OPML_BYTES = 2 * 1024 * 1024;
const MAX_FEEDS = 200;

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return json({ message: 'Expected an OPML upload.' }, { status: 400 });
	}

	const file = form.get('file');
	if (!(file instanceof File)) return json({ message: 'Choose an OPML file.' }, { status: 400 });
	if (file.size > MAX_OPML_BYTES) {
		return json({ message: 'That OPML file is too large.' }, { status: 400 });
	}

	const feeds = mapOpml(await file.text());
	if (feeds.length === 0)
		return json({ message: 'No feeds found in that OPML file.' }, { status: 400 });
	if (feeds.length > MAX_FEEDS) {
		return json({ message: `That file has more than ${MAX_FEEDS} feeds.` }, { status: 400 });
	}

	const imported: string[] = [];
	const duplicates: string[] = [];
	const failures: Array<{ url: string; message: string }> = [];

	for (const candidate of feeds) {
		try {
			const result = await subscribeToFeed(locals.user.id, candidate.url);
			if (result.status === 'duplicate') {
				duplicates.push(displayTitle(result.feed) || candidate.title || candidate.url);
			} else {
				imported.push(displayTitle(result.feed) || candidate.title || candidate.url);
			}
		} catch (error) {
			if (error instanceof FeedError) {
				failures.push({ url: candidate.url, message: error.message });
			} else {
				failures.push({ url: candidate.url, message: 'Could not subscribe to that feed.' });
			}
		}
	}

	return json({ imported, duplicates, failures });
};
