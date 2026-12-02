import { and, asc, eq, lte } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { job, type Job } from '#lib/server/db/schema.ts';
import { now } from '../clock.ts';
import { MAX_ATTEMPTS, nextRetryDelay } from './policy.ts';

const POLL_INTERVAL_MS = 1_500;

export class PermanentJobError extends Error {}

export type JobContext = { jobId: string; attempt: number; maxAttempts: number };

export type JobHandler = {
	run: (payload: Record<string, unknown>, context: JobContext) => void | Promise<void>;
	/** Called once, when a retryable job has run out of attempts. */
	onFinalFailure?: (payload: Record<string, unknown>, error: Error) => void;
};

const handlers = new Map<string, JobHandler>();
let timer: ReturnType<typeof setInterval> | null = null;
let activePass: Promise<void> | null = null;

export function registerJob(kind: string, handler: JobHandler): void {
	handlers.set(kind, handler);
}

export function enqueueJob(
	kind: string,
	payload: Record<string, unknown>,
	runAt: Date = now()
): string {
	const at = now();
	const id = crypto.randomUUID();
	db.insert(job)
		.values({
			id,
			kind,
			payload,
			status: 'queued',
			attempts: 0,
			runAt,
			createdAt: at,
			updatedAt: at
		})
		.run();

	return id;
}

function fail(jobRow: Job, error: Error, handler: JobHandler, permanent: boolean): void {
	const at = now();
	// `jobRow` is the row as it was before the claim; this failure belongs to the next attempt.
	const delay = permanent ? null : nextRetryDelay(jobRow.attempts + 1);

	if (delay === null) {
		db.update(job)
			.set({ status: 'failed', lastError: error.message, updatedAt: at })
			.where(eq(job.id, jobRow.id))
			.run();
		handler.onFinalFailure?.(jobRow.payload, error);
		return;
	}

	db.update(job)
		.set({
			status: 'queued',
			runAt: new Date(at.getTime() + delay),
			lastError: error.message,
			updatedAt: at
		})
		.where(eq(job.id, jobRow.id))
		.run();
}

async function runDueJob(): Promise<void> {
	const at = now();
	const due = db
		.select()
		.from(job)
		.where(and(eq(job.status, 'queued'), lte(job.runAt, at)))
		.orderBy(asc(job.runAt))
		.limit(1)
		.get();

	if (!due) return;

	const claimed = db
		.update(job)
		.set({ status: 'running', attempts: due.attempts + 1, updatedAt: at })
		.where(and(eq(job.id, due.id), eq(job.status, 'queued')))
		.run();

	if (claimed.changes === 0) return;

	const handler = handlers.get(due.kind);
	if (!handler) {
		db.update(job)
			.set({
				status: 'failed',
				lastError: `No handler registered for job kind "${due.kind}"`,
				updatedAt: now()
			})
			.where(eq(job.id, due.id))
			.run();
		return;
	}

	try {
		await handler.run(due.payload, {
			jobId: due.id,
			attempt: due.attempts + 1,
			maxAttempts: MAX_ATTEMPTS
		});
		db.update(job)
			.set({ status: 'done', lastError: null, updatedAt: now() })
			.where(eq(job.id, due.id))
			.run();
	} catch (error) {
		const normalized = error instanceof Error ? error : new Error(String(error));
		fail(due, normalized, handler, normalized instanceof PermanentJobError);
	}
}

/**
 * Works through the due queue, one job at a time. Concurrent callers share the same pass, so the
 * test clock hook can await the jobs it just made due instead of racing the poller.
 */
export function runDueJobs(): Promise<void> {
	if (activePass) return activePass;

	const pass = (async () => {
		// A busy single replica works through due jobs one at a time.
		for (let i = 0; i < 10; i++) {
			const before = db
				.select({ id: job.id })
				.from(job)
				.where(and(eq(job.status, 'queued'), lte(job.runAt, now())))
				.limit(1)
				.get();
			if (!before) break;
			await runDueJob();
		}
	})();

	activePass = pass;
	return pass.finally(() => {
		if (activePass === pass) activePass = null;
	});
}

/**
 * Returns jobs a previous process left `running` to the queue. The app runs as a single replica, so
 * at boot every `running` row is stale: no handler from the old process is still alive.
 */
export function resetRunningJobs(): number {
	const result = db
		.update(job)
		.set({ status: 'queued', updatedAt: now() })
		.where(eq(job.status, 'running'))
		.run();

	return result.changes;
}

/** Starts the in-process poller. Call once at server boot, never during a build. */
export function startJobRunner(): () => void {
	if (timer) return () => {};
	timer = setInterval(() => void runDueJobs(), POLL_INTERVAL_MS);
	timer.unref();
	void runDueJobs();

	return () => {
		if (timer) clearInterval(timer);
		timer = null;
	};
}
