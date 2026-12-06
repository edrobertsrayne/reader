export const POLL_INTERVAL_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const MAX_BACKOFF_MS = 24 * HOUR_MS;

/** The next poll delay after a failure: 1h, 2h, 4h … capped at 24h. */
export function pollBackoffMs(errorCount: number): number {
	const exponent = Math.max(0, errorCount - 1);
	return Math.min(HOUR_MS * 2 ** exponent, MAX_BACKOFF_MS);
}
