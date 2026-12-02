import { now } from '../clock.ts';
import { ensureExpiryScheduled, schedulePoll } from './schedule.ts';
import { registerJob } from './runner.ts';
import { expireFeedItems, getFeedById, pollFeedOnce } from '../feeds/store.ts';
import { expireInboundRaw } from '../email/ingest.ts';

const EXPIRY_INTERVAL_MS = 24 * 60 * 60 * 1000;

function rescheduleIfPresent(feedId: string): void {
	const current = getFeedById(feedId);
	if (current) schedulePoll(feedId, current.nextPollAt ?? now());
}

export function registerFeedJobs(): void {
	registerJob('poll_feed', {
		async run(payload) {
			const feedId = typeof payload.feedId === 'string' ? payload.feedId : '';
			if (!feedId) return;

			const { nextPollAt } = await pollFeedOnce(feedId);
			if (getFeedById(feedId)) schedulePoll(feedId, nextPollAt);
		},

		onFinalFailure(payload) {
			const feedId = typeof payload.feedId === 'string' ? payload.feedId : '';
			if (feedId) rescheduleIfPresent(feedId);
		}
	});

	registerJob('expire_feed_items', {
		run() {
			try {
				expireFeedItems();
				expireInboundRaw();
			} finally {
				// Keep the daily pass scheduled even when this run failed and will be retried.
				ensureExpiryScheduled(new Date(now().getTime() + EXPIRY_INTERVAL_MS));
			}
		}
	});
}
