import { json } from '@sveltejs/kit';
import { now } from '#lib/server/clock.ts';
import { getSettings } from '#lib/server/settings.ts';
import { snoozeOptions } from '#lib/snooze.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

	const settings = getSettings(locals.user.id);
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
