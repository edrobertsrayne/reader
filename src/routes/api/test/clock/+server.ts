import { json } from '@sveltejs/kit';
import { requireApiUser } from '#lib/server/session.ts';
import { TEST_CLOCK } from '$app/env/private';
import type { RequestHandler } from './$types';

/**
 * Test-only clock control. The static guard is resolved at build time, so in any build without
 * `TEST_CLOCK=1` the whole body below disappears and this answers 404 before authentication. Even
 * in a test build it still requires the owner's session.
 */
export const GET: RequestHandler = async () => {
	if (!TEST_CLOCK) return new Response(null, { status: 404 });
	requireApiUser();

	const { now } = await import('#lib/server/clock.ts');
	return json({ now: now().toISOString() });
};

export const POST: RequestHandler = async ({ request }) => {
	if (!TEST_CLOCK) return new Response(null, { status: 404 });
	requireApiUser();

	let body: unknown;
	try {
		body = await request.json();
	} catch {
		return json({ message: 'Expected a JSON object' }, { status: 400 });
	}

	const input = (body ?? {}) as { advanceMs?: unknown; reset?: unknown };
	const { advanceClock, now, resetClock } = await import('#lib/server/clock.ts');
	const { runDueJobs } = await import('#lib/server/jobs/runner.ts');

	if (input.reset === true) {
		resetClock();
	} else {
		if (typeof input.advanceMs !== 'number' || !Number.isFinite(input.advanceMs)) {
			return json({ message: 'Expected advanceMs' }, { status: 400 });
		}
		advanceClock(input.advanceMs);
	}

	await runDueJobs();

	return json({ now: now().toISOString(), marker: 'reader-test-clock-endpoint' });
};
