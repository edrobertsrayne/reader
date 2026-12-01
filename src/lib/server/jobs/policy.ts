/** Total attempts, including the first one. */
export const MAX_ATTEMPTS = 3;

const RETRY_DELAYS_MS = [2_000, 10_000];

/**
 * Delay before the next attempt, given the number of attempts already made. `null` means the job
 * has used its attempts and should be marked failed.
 */
export function nextRetryDelay(attempts: number): number | null {
	if (attempts >= MAX_ATTEMPTS) return null;
	return RETRY_DELAYS_MS[attempts - 1] ?? null;
}
