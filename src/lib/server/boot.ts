import { building } from '$app/env';
import { registerExtractJob } from './jobs/extract.ts';
import { startJobRunner } from './jobs/runner.ts';

// Job kinds must be registered before the runner can pick anything up. The runner itself never
// starts while `vite build` analyses server modules.
registerExtractJob();

if (!building) startJobRunner();
