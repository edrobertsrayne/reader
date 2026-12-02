import { json } from '@sveltejs/kit';
import { markDone, moveToInbox, snooze, togglePin } from '#lib/server/triage.ts';
import type { RequestHandler } from './$types';

type Input = { action?: unknown; ids?: unknown; until?: unknown };

function validIds(value: unknown): string[] {
	if (!Array.isArray(value)) return [];
	return [...new Set(value.filter((id): id is string => typeof id === 'string' && id.length > 0))];
}

export const POST: RequestHandler = async ({ locals, request }) => {
	if (!locals.user) return json({ message: 'Unauthorized' }, { status: 401 });

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ message: 'Expected a JSON object' }, { status: 400 });
	}

	const input = (body ?? {}) as Input;
	const ids = validIds(input.ids);
	if (ids.length === 0 || ids.length > 200) {
		return json({ message: 'Expected one or more item ids' }, { status: 400 });
	}

	switch (input.action) {
		case 'done':
			return json(markDone(locals.user.id, ids));
		case 'inbox':
			return json(moveToInbox(locals.user.id, ids));
		case 'pin':
			return json(togglePin(locals.user.id, ids));
		case 'snooze': {
			const until = typeof input.until === 'string' ? new Date(input.until) : null;
			if (!until || !Number.isFinite(until.getTime())) {
				return json({ message: 'Expected an ISO snooze time' }, { status: 400 });
			}
			return json(snooze(locals.user.id, ids, until));
		}
		default:
			return json({ message: 'Unknown action' }, { status: 400 });
	}
};
