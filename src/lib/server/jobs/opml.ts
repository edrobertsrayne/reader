import { eq } from 'drizzle-orm';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import { job } from '../db/schema.ts';
import { FeedError } from '../feeds/errors.ts';
import { displayTitle, subscribeToFeed } from '../feeds/store.ts';
import { enqueueJob, registerJob } from './runner.ts';

const JOB_KIND = 'import_opml';

export type OpmlCandidate = { url: string; title: string | null };

export type OpmlReport = {
	imported: string[];
	duplicates: string[];
	failures: Array<{ url: string; message: string }>;
};

export type OpmlJobStatus = {
	status: 'queued' | 'running' | 'done' | 'failed';
	report?: OpmlReport;
	message?: string;
};

export function enqueueOpmlImport(userId: string, feeds: OpmlCandidate[]): string {
	return enqueueJob(JOB_KIND, { userId, feeds });
}

/** The stored state of an import, scoped to the owner who started it. */
export function getOpmlImportStatus(userId: string, jobId: string): OpmlJobStatus | null {
	const row = db.select().from(job).where(eq(job.id, jobId)).get();
	if (!row || row.kind !== JOB_KIND || row.payload.userId !== userId) return null;

	const report = row.payload.report as OpmlReport | undefined;
	if (row.status === 'done') {
		return { status: 'done', report: report ?? { imported: [], duplicates: [], failures: [] } };
	}
	if (row.status === 'failed') {
		return { status: 'failed', message: row.lastError ?? 'The import failed.' };
	}

	return { status: row.status === 'running' ? 'running' : 'queued', report };
}

async function runImport(feeds: OpmlCandidate[], userId: string): Promise<OpmlReport> {
	const report: OpmlReport = { imported: [], duplicates: [], failures: [] };

	for (const candidate of feeds) {
		try {
			const result = await subscribeToFeed(userId, candidate.url);
			if (result.status === 'duplicate') {
				report.duplicates.push(displayTitle(result.feed) || candidate.title || candidate.url);
			} else {
				report.imported.push(displayTitle(result.feed) || candidate.title || candidate.url);
			}
		} catch (error) {
			report.failures.push({
				url: candidate.url,
				message: error instanceof FeedError ? error.message : 'Could not subscribe to that feed.'
			});
		}
	}

	return report;
}

export function registerOpmlJob(): void {
	registerJob(JOB_KIND, {
		async run(payload, context) {
			const userId = typeof payload.userId === 'string' ? payload.userId : '';
			const feeds = Array.isArray(payload.feeds) ? (payload.feeds as OpmlCandidate[]) : [];
			if (!userId || feeds.length === 0) return;

			const report = await runImport(feeds, userId);

			// Keep the report on the job row so the dialog can poll for it after the request ends.
			db.update(job)
				.set({ payload: { ...payload, report }, updatedAt: now() })
				.where(eq(job.id, context.jobId))
				.run();
		}
	});
}
