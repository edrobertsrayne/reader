import { error, json } from '@sveltejs/kit';
import { isIanaTimeZone } from '#lib/snooze.ts';
import type { Theme, Typography } from '#lib/server/db/schema.ts';
import { getSettings, updateSettings, type SettingsPatch } from '#lib/server/settings.ts';
import type { RequestHandler } from './$types';

function signedInUser(locals: App.Locals) {
	if (!locals.user) error(401, 'Unauthorized');
	return locals.user;
}

const themes: Theme[] = ['system', 'light', 'dark'];

function isTypography(value: unknown): value is Typography {
	if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
	const input = value as Record<string, unknown>;

	return (
		(input.font === 'serif' || input.font === 'sans') &&
		typeof input.size === 'number' &&
		Number.isInteger(input.size) &&
		input.size >= 14 &&
		input.size <= 26 &&
		(input.width === 'narrow' || input.width === 'normal' || input.width === 'wide') &&
		(input.lineHeight === 'tight' || input.lineHeight === 'normal' || input.lineHeight === 'loose')
	);
}

export const GET: RequestHandler = ({ locals }) => {
	const user = signedInUser(locals);
	return json(getSettings(user.id));
};

export const POST: RequestHandler = async ({ locals, request }) => {
	const user = signedInUser(locals);

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		error(400, 'Expected a JSON object');
	}

	if (!body || typeof body !== 'object' || Array.isArray(body)) {
		error(400, 'Expected a JSON object');
	}

	const input = body as Record<string, unknown>;
	const patch: SettingsPatch = {};

	if ('theme' in input) {
		const theme = input.theme;
		if (typeof theme !== 'string' || !themes.includes(theme as Theme)) {
			error(400, 'Invalid theme');
		}
		patch.theme = theme as Theme;
	}

	if ('sidebarOpen' in input) {
		if (typeof input.sidebarOpen !== 'boolean') error(400, 'Invalid sidebarOpen');
		patch.sidebarOpen = input.sidebarOpen;
	}

	if ('infoOpen' in input) {
		if (typeof input.infoOpen !== 'boolean') error(400, 'Invalid infoOpen');
		patch.infoOpen = input.infoOpen;
	}

	if ('timezone' in input) {
		if (typeof input.timezone !== 'string' || input.timezone.length > 64) {
			error(400, 'Invalid timezone');
		}
		if (input.timezone !== '' && !isIanaTimeZone(input.timezone)) {
			error(400, 'Unknown timezone');
		}
		patch.timezone = input.timezone;
	}

	if ('typography' in input) {
		if (!isTypography(input.typography)) error(400, 'Invalid typography');
		patch.typography = input.typography;
	}

	if (Object.keys(patch).length === 0) error(400, 'No settings supplied');

	return json(updateSettings(user.id, patch));
};
