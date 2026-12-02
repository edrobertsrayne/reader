import { error, json } from '@sveltejs/kit';
import {
	inboundAddress,
	inboundEnabled,
	regenerateInboundToken
} from '#lib/server/email/address.ts';
import { requireApiUser } from '#lib/server/session.ts';
import type { RequestHandler } from './$types';

/** Replaces the owner's inbound address. The previous address stops receiving mail at once. */
export const POST: RequestHandler = () => {
	const user = requireApiUser();
	if (!inboundEnabled()) error(404, 'Inbound email is not enabled');

	return json({ address: inboundAddress(regenerateInboundToken(user.id)) });
};
