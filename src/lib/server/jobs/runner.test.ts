import { eq } from 'drizzle-orm';
import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '#lib/server/db/index.ts';
import { job } from '#lib/server/db/schema.ts';
import { advanceClock, now, resetClock } from '../clock.ts';
import { nextRetryDelay } from './policy.ts';
import { enqueueJob, registerJob, resetRunningJobs, runDueJobs } from './runner.ts';

beforeEach(() => {
	db.delete(job).run();
	resetClock();
});

describe('job runner', () => {
	it('retries a failed job after the policy delay and succeeds on the next pass', async () => {
		const seen: number[] = [];
		registerJob('retry-test', {
			run(_payload, context) {
				seen.push(context.attempt);
				if (context.attempt === 1) throw new Error('transient');
			}
		});

		const id = enqueueJob('retry-test', {});
		await runDueJobs();

		const retried = db.select().from(job).where(eq(job.id, id)).get();
		expect(retried?.status).toBe('queued');
		expect(retried?.lastError).toBe('transient');
		expect(retried?.attempts).toBe(1);

		const delay = nextRetryDelay(1);
		expect(delay).toBeTypeOf('number');
		expect(retried!.runAt.getTime() - now().getTime()).toBeLessThanOrEqual(delay!);
		expect(retried!.runAt.getTime() - now().getTime()).toBeGreaterThan(delay! - 100);

		advanceClock(delay!);
		await runDueJobs();

		const done = db.select().from(job).where(eq(job.id, id)).get();
		expect(done?.status).toBe('done');
		expect(done?.attempts).toBe(2);
		expect(seen).toEqual([1, 2]);
	});

	it('gives up once the retry policy is exhausted', async () => {
		registerJob('always-fails', {
			run() {
				throw new Error('still broken');
			}
		});

		const id = enqueueJob('always-fails', {});
		await runDueJobs();
		advanceClock(nextRetryDelay(1)!);
		await runDueJobs();
		advanceClock(nextRetryDelay(2)!);
		await runDueJobs();

		const failed = db.select().from(job).where(eq(job.id, id)).get();
		expect(failed?.status).toBe('failed');
		expect(failed?.attempts).toBe(3);
	});

	it('returns jobs left running by a previous process to the queue', () => {
		const at = now();
		const row = {
			id: 'stale',
			kind: 'extract',
			payload: {},
			status: 'running' as const,
			attempts: 1,
			runAt: at,
			createdAt: at,
			updatedAt: at
		};
		db.insert(job).values(row).run();
		db.insert(job)
			.values({ ...row, id: 'finished', status: 'done' })
			.run();

		expect(resetRunningJobs()).toBe(1);

		const recovered = db.select().from(job).where(eq(job.id, 'stale')).get();
		expect(recovered?.status).toBe('queued');
		expect(recovered?.attempts).toBe(1);
		expect(db.select().from(job).where(eq(job.id, 'finished')).get()?.status).toBe('done');
	});
});
