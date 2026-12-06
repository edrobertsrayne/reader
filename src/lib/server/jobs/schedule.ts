import { and, eq, sql } from 'drizzle-orm';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import { job } from '../db/schema.ts';
import { enqueueJob } from './runner.ts';

function queuedFeedPoll(feedId: string): boolean {
	return Boolean(
		db
			.select({ id: job.id })
			.from(job)
			.where(
				and(
					eq(job.kind, 'poll_feed'),
					eq(job.status, 'queued'),
					sql`json_extract(${job.payload}, '$.feedId') = ${feedId}`
				)
			)
			.get()
	);
}

/** Queues the feed's next poll unless one is already waiting. */
export function schedulePoll(feedId: string, runAt: Date): void {
	if (queuedFeedPoll(feedId)) return;
	enqueueJob('poll_feed', { feedId }, runAt);
}

/** Queues the daily raw-email cleanup unless one is already waiting. */
export function ensureInboundRawExpiryScheduled(runAt: Date = now()): void {
	const queued = db
		.select({ id: job.id })
		.from(job)
		.where(and(eq(job.kind, 'expire_inbound_raw'), eq(job.status, 'queued')))
		.get();

	if (!queued) enqueueJob('expire_inbound_raw', {}, runAt);
}
