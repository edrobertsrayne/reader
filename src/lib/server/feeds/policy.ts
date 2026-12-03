import type { Feed, Item } from '../db/schema.ts';

export const POLL_INTERVAL_MS = 30 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const MAX_BACKOFF_MS = 24 * HOUR_MS;
export const AUTO_DONE_DEFAULT_DAYS = 30;

/** The next poll delay after a failure: 1h, 2h, 4h … capped at 24h. */
export function pollBackoffMs(errorCount: number): number {
	const exponent = Math.max(0, errorCount - 1);
	return Math.min(HOUR_MS * 2 ** exponent, MAX_BACKOFF_MS);
}

export type AutoDoneItem = Pick<
	Item,
	'feedId' | 'state' | 'pinned' | 'readAt' | 'savedAt' | 'progress' | 'enteredInboxAt'
>;
export type AutoDoneFeed = Pick<Feed, 'id' | 'autoDoneDays'>;

/**
 * Auto-done is only for feed items the owner never touched: still in the inbox, unpinned, unread,
 * unstarted (no reading progress), not saved and older than the feed's threshold. Saved articles
 * are never affected.
 */
export function shouldAutoDone(item: AutoDoneItem, feed: AutoDoneFeed | null, now: Date): boolean {
	if (!feed || feed.autoDoneDays === null) return false;
	if (item.feedId !== feed.id) return false;
	if (item.state !== 'inbox') return false;
	if (item.pinned || item.readAt || item.savedAt || item.progress > 0) return false;

	const threshold = now.getTime() - feed.autoDoneDays * DAY_MS;
	return item.enteredInboxAt.getTime() < threshold;
}
