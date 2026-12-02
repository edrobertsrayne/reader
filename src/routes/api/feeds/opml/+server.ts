import { json } from '@sveltejs/kit';
import { mapOpml } from '#lib/server/feeds/parse.ts';
import { enqueueOpmlImport, getOpmlImportStatus } from '#lib/server/jobs/opml.ts';
import { requireApiUser } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

const MAX_OPML_BYTES = 2 * 1024 * 1024;
const MAX_FEEDS = 200;

export const POST: RequestHandler = async ({ request }) => {
	const user = requireApiUser();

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

	const jobId = enqueueOpmlImport(user.id, feeds);
	return json({ jobId }, { status: 202 });
};

export const GET: RequestHandler = ({ url }) => {
	const user = requireApiUser();
	const jobId = url.searchParams.get('jobId') ?? '';
	if (!jobId) return json({ message: 'Expected an import id' }, { status: 400 });

	const status = getOpmlImportStatus(user.id, jobId);
	if (!status) return json({ message: 'That import was not found.' }, { status: 404 });

	return json(status);
};
