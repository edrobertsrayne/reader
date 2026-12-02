import { ensureInboundToken, inboundAddress, inboundEnabled } from '#lib/server/email/address.ts';
import { listInboundProblems } from '#lib/server/email/messages.ts';
import { requireUser } from '#lib/server/session.ts';
import { getSettings } from '#lib/server/settings.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = () => {
	const user = requireUser();
	if (!inboundEnabled()) return { inbound: null };

	return {
		inbound: {
			// The address is created the first time the owner opens Settings with the feature on.
			address: inboundAddress(getSettings(user.id).inboundToken ?? ensureInboundToken(user.id)),
			problems: listInboundProblems(user.id)
		}
	};
};
