import { json } from '@sveltejs/kit';
import { requireApiUser } from '#lib/server/session.ts';
import { now } from '#lib/server/clock.ts';
import { getSettings } from '#lib/server/settings.ts';
import { snoozeOptions } from '#lib/snooze.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	const user = requireApiUser();

	const settings = getSettings(user.id);
	const timezone = settings.timezone || 'UTC';
	const at = now();

	return json({
		now: at.toISOString(),
		timezone,
		options: snoozeOptions(at, timezone).map((option) => ({
			preset: option.preset,
			at: option.at.toISOString()
		}))
	});
};
