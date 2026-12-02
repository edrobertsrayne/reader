/**
 * The one server clock. Every timestamp and expiry comparison in server code goes through here, so
 * the test-only clock hook can move the whole app forward without patching `Date`.
 */

let offsetMs = 0;

export function now(): Date {
	return new Date(Date.now() + offsetMs);
}

/** Moves the clock forward (or backward for a negative amount) and returns the new now. */
export function advanceClock(ms: number): Date {
	offsetMs += ms;
	return now();
}

export function resetClock(): void {
	offsetMs = 0;
}
