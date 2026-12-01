import { and, asc, eq, lte } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { job, type Job } from '#lib/server/db/schema.ts';
import { MAX_ATTEMPTS, nextRetryDelay } from './policy.ts';

const POLL_INTERVAL_MS = 1_500;

export class PermanentJobError extends Error {}

export type JobContext = { attempt: number; maxAttempts: number };

export type JobHandler = {
	run: (payload: Record<string, unknown>, context: JobContext) => Promise<void>;
	/** Called once, when a retryable job has run out of attempts. */
	onFinalFailure?: (payload: Record<string, unknown>, error: Error) => void;
};

const handlers = new Map<string, JobHandler>();
let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;

export function registerJob(kind: string, handler: JobHandler): void {
	handlers.set(kind, handler);
}

export function enqueueJob(
	kind: string,
	payload: Record<string, unknown>,
	runAt: Date = new Date()
): string {
	const now = new Date();
	const id = crypto.randomUUID();
	db.insert(job)
		.values({
			id,
			kind,
			payload,
			status: 'queued',
			attempts: 0,
			runAt,
			createdAt: now,
			updatedAt: now
		})
		.run();

	return id;
}

function fail(jobRow: Job, error: Error, handler: JobHandler, permanent: boolean): void {
	const now = new Date();
	const delay = permanent ? null : nextRetryDelay(jobRow.attempts);

	if (delay === null) {
		db.update(job)
			.set({ status: 'failed', lastError: error.message, updatedAt: now })
			.where(eq(job.id, jobRow.id))
			.run();
		handler.onFinalFailure?.(jobRow.payload, error);
		return;
	}

	db.update(job)
		.set({
			status: 'queued',
			runAt: new Date(now.getTime() + delay),
			lastError: error.message,
			updatedAt: now
		})
		.where(eq(job.id, jobRow.id))
		.run();
}

async function runDueJob(): Promise<void> {
	const now = new Date();
	const due = db
		.select()
		.from(job)
		.where(and(eq(job.status, 'queued'), lte(job.runAt, now)))
		.orderBy(asc(job.runAt))
		.limit(1)
		.get();

	if (!due) return;

	const claimed = db
		.update(job)
		.set({ status: 'running', attempts: due.attempts + 1, updatedAt: now })
		.where(and(eq(job.id, due.id), eq(job.status, 'queued')))
		.run();

	if (claimed.changes === 0) return;

	const handler = handlers.get(due.kind);
	if (!handler) {
		db.update(job)
			.set({
				status: 'failed',
				lastError: `No handler registered for job kind "${due.kind}"`,
				updatedAt: new Date()
			})
			.where(eq(job.id, due.id))
			.run();
		return;
	}

	try {
		await handler.run(due.payload, {
			attempt: due.attempts + 1,
			maxAttempts: MAX_ATTEMPTS
		});
		db.update(job)
			.set({ status: 'done', lastError: null, updatedAt: new Date() })
			.where(eq(job.id, due.id))
			.run();
	} catch (error) {
		const normalized = error instanceof Error ? error : new Error(String(error));
		fail(due, normalized, handler, normalized instanceof PermanentJobError);
	}
}

async function tick(): Promise<void> {
	if (ticking) return;
	ticking = true;

	try {
		// A busy single replica works through due jobs one at a time.
		for (let i = 0; i < 10; i++) {
			const before = db
				.select({ id: job.id })
				.from(job)
				.where(and(eq(job.status, 'queued'), lte(job.runAt, new Date())))
				.limit(1)
				.get();
			if (!before) break;
			await runDueJob();
		}
	} finally {
		ticking = false;
	}
}

/** Starts the in-process poller. Call once at server boot, never during a build. */
export function startJobRunner(): () => void {
	if (timer) return () => {};
	timer = setInterval(() => void tick(), POLL_INTERVAL_MS);
	timer.unref();
	void tick();

	return () => {
		if (timer) clearInterval(timer);
		timer = null;
	};
}
