import { describe, expect, it } from 'vitest';
import {
	DONE_LABEL,
	MARK_DONE,
	MARKED_NEW,
	MARK_NEW,
	MARK_SEEN,
	MOVE_TO_INBOX,
	NEW_LABEL,
	SEEN_LABEL
} from '#lib/terminology.ts';

describe('terminology', () => {
	it('names the triage state and actions the way the UI shows them', () => {
		expect(DONE_LABEL).toBe('Done');
		expect(MARK_DONE).toBe('Mark done');
		expect(MOVE_TO_INBOX).toBe('Move to inbox');
	});

	it('names the bold-title indicator New / Seen instead of read', () => {
		expect(NEW_LABEL).toBe('New');
		expect(SEEN_LABEL).toBe('Seen');
		expect(MARK_NEW).toBe('Mark new');
		expect(MARK_SEEN).toBe('Mark seen');
		expect(MARKED_NEW).toBe('Marked new');
	});
});
