import { building } from '$app/env';
import { registerExtractJob } from './jobs/extract.ts';
import { registerFeedJobs } from './jobs/feed.ts';
import { ensureFeedJobs } from './feeds/store.ts';
import { startJobRunner } from './jobs/runner.ts';
import { ensureWakeScheduled, registerWakeJob } from './jobs/wake.ts';
import { tryHarderAvailable } from './playwright.ts';

// Job kinds must be registered before the runner can pick anything up. The runner itself never
// starts while `vite build` analyses server modules.
registerExtractJob();
registerFeedJobs();
registerWakeJob();

if (!building) {
	ensureWakeScheduled();
	ensureFeedJobs();
	// Warm the optional headless-browser probe so "Try harder" is either shown or hidden from the
	// first request; a missing Chromium must never block the rest of the app.
	void tryHarderAvailable();
	startJobRunner();
}
