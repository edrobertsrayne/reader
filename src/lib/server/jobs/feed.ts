import { now } from '../clock.ts';
import { schedulePoll } from './schedule.ts';
import { registerJob } from './runner.ts';
import { getFeedById, pollFeedOnce } from '../feeds/store.ts';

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
}
