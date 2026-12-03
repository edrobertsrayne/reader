import { getSettings } from '#lib/server/settings.ts';
import { requireUser } from '#lib/server/session.ts';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = () => {
	const user = requireUser();
	return { settings: getSettings(user.id), userId: user.id };
};
