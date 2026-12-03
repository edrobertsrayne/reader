import { describe, expect, it } from 'vitest';
import { calendarDayKey, groupItems } from './groups.ts';

type Row = { id: string; pinned: boolean; enteredInboxAt: Date };

function row(id: string, enteredInboxAt: string, pinned = false): Row {
	return { id, pinned, enteredInboxAt: new Date(enteredInboxAt) };
}

describe('groupItems', () => {
	it('puts pinned rows first and omits empty groups', () => {
		const now = new Date('2026-03-01T12:00:00Z');
		const groups = groupItems(
			[
				row('earlier', '2026-02-20T12:00:00Z'),
				row('pinned-a', '2026-02-01T12:00:00Z', true),
				row('today', '2026-03-01T09:00:00Z'),
				row('pinned-b', '2026-03-01T08:00:00Z', true)
			],
			{ now, timeZone: 'UTC' }
		);

		expect(groups.map((group) => group.label)).toEqual(['Pinned', 'Today', 'Earlier']);
		expect(groups.map((group) => group.count)).toEqual([2, 1, 1]);
		expect(groups[0].items.map((item) => item.id)).toEqual(['pinned-a', 'pinned-b']);
		expect(groups[1].items.map((item) => item.id)).toEqual(['today']);
		expect(groups[2].items.map((item) => item.id)).toEqual(['earlier']);
	});

	it('keeps the input order inside each group', () => {
		const now = new Date('2026-03-01T12:00:00Z');
		const groups = groupItems(
			[
				row('t1', '2026-03-01T11:00:00Z'),
				row('e1', '2026-02-20T11:00:00Z'),
				row('t2', '2026-03-01T10:00:00Z'),
				row('e2', '2026-02-19T11:00:00Z')
			],
			{ now, timeZone: 'UTC' }
		);

		expect(groups[0].items.map((item) => item.id)).toEqual(['t1', 't2']);
		expect(groups[1].items.map((item) => item.id)).toEqual(['e1', 'e2']);
	});

	it('leaves pinned rows in time order when pinnedFirst is off', () => {
		const now = new Date('2026-03-01T12:00:00Z');
		const groups = groupItems(
			[row('today', '2026-03-01T09:00:00Z', true), row('earlier', '2026-02-20T12:00:00Z', true)],
			{ now, timeZone: 'UTC', pinnedFirst: false }
		);

		expect(groups.map((group) => group.label)).toEqual(['Today', 'Earlier']);
	});

	it('groups by the time accessor instead of enteredInboxAt', () => {
		const now = new Date('2026-03-01T12:00:00Z');
		// Entered long ago, finished today: belongs in Today when grouped by the finish time.
		const finishedToday = {
			...row('finished', '2026-01-01T12:00:00Z'),
			doneAt: new Date('2026-03-01T10:00:00Z')
		};
		const groups = groupItems([finishedToday], {
			now,
			timeZone: 'UTC',
			timeOf: (item) => item.doneAt
		});

		expect(groups.map((group) => group.label)).toEqual(['Today']);
	});

	it('keeps a row stamped after now in Today, so skewed clocks never reorder the list', () => {
		const now = new Date('2026-03-01T12:00:00Z');
		const groups = groupItems(
			[
				row('tomorrow', '2026-03-02T08:00:00Z'),
				row('today', '2026-03-01T09:00:00Z'),
				row('old', '2026-02-01T09:00:00Z')
			],
			{ now, timeZone: 'UTC' }
		);

		expect(groups.map((group) => group.label)).toEqual(['Today', 'Earlier']);
		expect(groups[0].items.map((item) => item.id)).toEqual(['tomorrow', 'today']);
	});

	it('returns no groups for an empty list', () => {
		expect(groupItems([], { now: new Date(), timeZone: 'UTC' })).toEqual([]);
	});

	it('uses the local calendar day, not a fixed 24 hours', () => {
		const now = new Date('2026-03-01T12:00:00Z');
		const groups = groupItems(
			[
				row('just-after-midnight', '2026-03-01T00:00:01Z'),
				row('just-before-midnight', '2026-02-28T23:59:59Z')
			],
			{ now, timeZone: 'UTC' }
		);

		expect(groups.map((group) => group.label)).toEqual(['Today', 'Earlier']);
		expect(groups[0].items.map((item) => item.id)).toEqual(['just-after-midnight']);
		expect(groups[1].items.map((item) => item.id)).toEqual(['just-before-midnight']);
	});

	it('respects the user timezone when deciding the day', () => {
		const now = new Date('2026-03-01T03:30:00Z');
		// `now` is 22:30 on 28 February in New York but 1 March in UTC. This row is 18:00 on
		// 28 February in New York (the same local day as `now`) but 28 February 23:00 in UTC, a
		// day before UTC's today. Only the New York reading calls it Today.
		const sameNewYorkDay = row('same-ny-day', '2026-02-28T23:00:00Z');
		expect(groupItems([sameNewYorkDay], { now, timeZone: 'America/New_York' })[0].label).toBe(
			'Today'
		);
		expect(groupItems([sameNewYorkDay], { now, timeZone: 'UTC' })[0].label).toBe('Earlier');

		// 17:00 on 27 February in New York, a day before the local today in both zones.
		const previousNewYorkDay = row('previous-ny-day', '2026-02-27T22:00:00Z');
		expect(groupItems([previousNewYorkDay], { now, timeZone: 'America/New_York' })[0].label).toBe(
			'Earlier'
		);
	});

	it('falls back to the local timezone for a bad timezone name', () => {
		const date = new Date('2026-03-01T12:00:00Z');
		expect(calendarDayKey(date, 'Not/AZone')).toBe(calendarDayKey(date));
	});
});
