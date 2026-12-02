import { and, eq } from 'drizzle-orm';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import { job } from '../db/schema.ts';
import { wakeSnoozed } from '../triage.ts';
import { enqueueJob, registerJob } from './runner.ts';

const WAKE_INTERVAL_MS = 60_000;

/** Queues the next wake pass unless one is already waiting. */
export function ensureWakeScheduled(runAt: Date = now()): void {
	const queued = db
		.select({ id: job.id })
		.from(job)
		.where(and(eq(job.kind, 'wake_snoozed'), eq(job.status, 'queued')))
		.get();

	if (!queued) enqueueJob('wake_snoozed', {}, runAt);
}

export function registerWakeJob(): void {
	registerJob('wake_snoozed', {
		run() {
			try {
				wakeSnoozed();
			} finally {
				// A transient failure must not end the wake loop; the queued pass keeps it alive.
				ensureWakeScheduled(new Date(now().getTime() + WAKE_INTERVAL_MS));
			}
		}
	});
}
