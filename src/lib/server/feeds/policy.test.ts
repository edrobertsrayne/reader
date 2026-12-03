import { describe, expect, it } from 'vitest';
import type { AutoDoneFeed, AutoDoneItem } from './policy.ts';
import { pollBackoffMs, shouldAutoDone } from './policy.ts';

const NOW = new Date('2026-12-02T12:00:00Z');
const DAY = 24 * 60 * 60 * 1000;

function item(overrides: Partial<AutoDoneItem> = {}): AutoDoneItem {
	return {
		feedId: 'feed-1',
		state: 'inbox',
		pinned: false,
		readAt: null,
		savedAt: null,
		progress: 0,
		enteredInboxAt: new Date(NOW.getTime() - 31 * DAY),
		...overrides
	};
}

function feed(overrides: Partial<AutoDoneFeed> = {}): AutoDoneFeed {
	return { id: 'feed-1', autoDoneDays: 30, ...overrides };
}

describe('shouldAutoDone', () => {
	it('marks an untouched feed item older than the threshold', () => {
		expect(shouldAutoDone(item(), feed(), NOW)).toBe(true);
	});

	it('keeps an item younger than the threshold', () => {
		expect(
			shouldAutoDone(item({ enteredInboxAt: new Date(NOW.getTime() - 29 * DAY) }), feed(), NOW)
		).toBe(false);
	});

	it('treats the exact boundary as not yet older', () => {
		expect(
			shouldAutoDone(item({ enteredInboxAt: new Date(NOW.getTime() - 30 * DAY) }), feed(), NOW)
		).toBe(false);
	});

	it('never runs when the feed turned auto-done off or is gone', () => {
		expect(shouldAutoDone(item(), feed({ autoDoneDays: null }), NOW)).toBe(false);
		expect(shouldAutoDone(item(), null, NOW)).toBe(false);
	});

	it('only considers items belonging to that feed', () => {
		expect(shouldAutoDone(item({ feedId: 'other' }), feed(), NOW)).toBe(false);
		expect(shouldAutoDone(item({ feedId: null }), feed(), NOW)).toBe(false);
	});

	it('excludes snoozed and done items', () => {
		expect(shouldAutoDone(item({ state: 'snoozed' }), feed(), NOW)).toBe(false);
		expect(shouldAutoDone(item({ state: 'done' }), feed(), NOW)).toBe(false);
	});

	it('excludes pinned, opened and saved items', () => {
		expect(shouldAutoDone(item({ pinned: true }), feed(), NOW)).toBe(false);
		expect(shouldAutoDone(item({ readAt: new Date(NOW.getTime() - DAY) }), feed(), NOW)).toBe(
			false
		);
		expect(shouldAutoDone(item({ savedAt: new Date(NOW.getTime() - DAY) }), feed(), NOW)).toBe(
			false
		);
	});

	it('excludes items with reading progress, which opening no longer marks as read', () => {
		expect(shouldAutoDone(item({ progress: 0.3 }), feed(), NOW)).toBe(false);
		expect(shouldAutoDone(item({ progress: 1 }), feed(), NOW)).toBe(false);
		expect(shouldAutoDone(item({ progress: 0 }), feed(), NOW)).toBe(true);
	});

	it('honours a custom threshold', () => {
		const tenDays = item({ enteredInboxAt: new Date(NOW.getTime() - 11 * DAY) });
		expect(shouldAutoDone(tenDays, feed({ autoDoneDays: 10 }), NOW)).toBe(true);
		expect(shouldAutoDone(tenDays, feed({ autoDoneDays: 14 }), NOW)).toBe(false);
	});
});

describe('pollBackoffMs', () => {
	const HOUR = 60 * 60 * 1000;

	it('grows 1h, 2h, 4h and so on', () => {
		expect([1, 2, 3, 4, 5].map(pollBackoffMs)).toEqual(
			[1, 2, 4, 8, 16].map((hours) => hours * HOUR)
		);
	});

	it('caps at 24 hours', () => {
		expect(pollBackoffMs(6)).toBe(24 * HOUR);
		expect(pollBackoffMs(40)).toBe(24 * HOUR);
	});
});
