import { building } from '$app/env';
import { registerExtractJob } from './jobs/extract.ts';
import { registerFeedJobs } from './jobs/feed.ts';
import { registerEmailJobs } from './email/ingest.ts';
import { registerOpmlJob } from './jobs/opml.ts';
import { ensureFeedJobs } from './feeds/store.ts';
import { startJobRunner, resetRunningJobs } from './jobs/runner.ts';
import { ensureInboundRawExpiryScheduled } from './jobs/schedule.ts';
import { ensureWakeScheduled, registerWakeJob } from './jobs/wake.ts';
import { tryHarderAvailable } from './playwright.ts';

// Job kinds must be registered before the runner can pick anything up. The runner itself never
// starts while `vite build` analyses server modules.
registerExtractJob();
registerFeedJobs();
registerOpmlJob();
registerEmailJobs();
registerWakeJob();

if (!building) {
	resetRunningJobs();
	ensureWakeScheduled();
	ensureFeedJobs();
	ensureInboundRawExpiryScheduled();
	// Warm the optional headless-browser probe so "Try harder" is either shown or hidden from the
	// first request; a missing Chromium must never block the rest of the app.
	void tryHarderAvailable();
	startJobRunner();
}
