import { INBOUND_EMAIL_SECRET } from '$app/env/private';
import { receiveEmail } from '#lib/server/email/receive.ts';
import type { RequestHandler } from './$types';

/**
 * Receives raw mail from the Cloudflare Email Worker. It has no session: the shared secret is the
 * credential, and `receiveEmail` answers 404 for every case that should look like "no such
 * address", including the feature being off.
 */
export const POST: RequestHandler = async ({ request }) => {
	const status = await receiveEmail({
		secret: INBOUND_EMAIL_SECRET,
		authorization: request.headers.get('authorization'),
		contentType: request.headers.get('content-type'),
		envelopeTo: request.headers.get('x-envelope-to'),
		envelopeFrom: request.headers.get('x-envelope-from'),
		readBody: async () => Buffer.from(await request.arrayBuffer())
	});

	return new Response(null, { status });
};
