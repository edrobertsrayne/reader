import { describe, expect, it } from 'vitest';
import { snoozeOptions, snoozeTime } from './snooze.ts';

describe('snoozeTime', () => {
	it('rounds later today up to the hour', () => {
		expect(snoozeTime('later', new Date('2026-06-01T09:20:00Z'), 'UTC').toISOString()).toBe(
			'2026-06-01T13:00:00.000Z'
		);
		expect(snoozeTime('later', new Date('2026-06-01T09:00:00Z'), 'UTC').toISOString()).toBe(
			'2026-06-01T12:00:00.000Z'
		);
	});

	it('moves later today to tomorrow morning after 18:00 local time', () => {
		expect(
			snoozeTime('later', new Date('2026-06-01T23:30:00Z'), 'America/New_York').toISOString()
		).toBe('2026-06-02T12:00:00.000Z');
		expect(
			snoozeTime('later', new Date('2026-06-01T19:00:00Z'), 'Europe/Berlin').toISOString()
		).toBe('2026-06-02T06:00:00.000Z');
	});

	it('puts tomorrow at 08:00 in each timezone', () => {
		const now = new Date('2026-06-01T23:30:00Z');
		expect(snoozeTime('tomorrow', now, 'UTC').toISOString()).toBe('2026-06-02T08:00:00.000Z');
		expect(snoozeTime('tomorrow', now, 'Asia/Tokyo').toISOString()).toBe(
			'2026-06-02T23:00:00.000Z'
		);
		expect(snoozeTime('tomorrow', now, 'America/New_York').toISOString()).toBe(
			'2026-06-02T12:00:00.000Z'
		);
		expect(snoozeTime('tomorrow', now, 'Australia/Sydney').toISOString()).toBe(
			'2026-06-02T22:00:00.000Z'
		);
	});

	it('waits for the coming Saturday on a weekday', () => {
		// Friday 5 June 2026, 10:00 in Berlin.
		expect(
			snoozeTime('weekend', new Date('2026-06-05T08:00:00Z'), 'Europe/Berlin').toISOString()
		).toBe('2026-06-06T06:00:00.000Z');
	});

	it('treats Saturday and Sunday as next weekend', () => {
		expect(
			snoozeTime('weekend', new Date('2026-06-06T10:00:00Z'), 'Europe/Berlin').toISOString()
		).toBe('2026-06-13T06:00:00.000Z');
		expect(
			snoozeTime('weekend', new Date('2026-06-07T10:00:00Z'), 'Europe/Berlin').toISOString()
		).toBe('2026-06-13T06:00:00.000Z');
	});

	it('puts next week on the coming Monday, or the one after when today is Monday', () => {
		expect(snoozeTime('next-week', new Date('2026-06-07T10:00:00Z'), 'UTC').toISOString()).toBe(
			'2026-06-08T08:00:00.000Z'
		);
		expect(snoozeTime('next-week', new Date('2026-06-08T10:00:00Z'), 'UTC').toISOString()).toBe(
			'2026-06-15T08:00:00.000Z'
		);
	});

	it('keeps 08:00 local across a spring-forward transition', () => {
		// Berlin moves from CET to CEST at 02:00 on 29 March 2026.
		expect(
			snoozeTime('tomorrow', new Date('2026-03-28T12:00:00Z'), 'Europe/Berlin').toISOString()
		).toBe('2026-03-29T06:00:00.000Z');
	});

	it('keeps 08:00 local across a fall-back transition', () => {
		// Berlin moves from CEST to CET at 03:00 on 25 October 2026.
		expect(
			snoozeTime('tomorrow', new Date('2026-10-24T12:00:00Z'), 'Europe/Berlin').toISOString()
		).toBe('2026-10-25T07:00:00.000Z');
	});

	it('picks someday 1-3 months out with an injected random source', () => {
		expect(
			snoozeTime(
				'someday',
				new Date('2026-06-01T12:00:00Z'),
				'Europe/Berlin',
				() => 0
			).toISOString()
		).toBe('2026-07-01T06:00:00.000Z');
		expect(
			snoozeTime(
				'someday',
				new Date('2026-06-01T12:00:00Z'),
				'Europe/Berlin',
				() => 0.999
			).toISOString()
		).toBe('2026-08-30T06:00:00.000Z');
	});

	it('always returns a future instant', () => {
		const now = new Date('2026-12-01T12:34:56Z');
		for (const option of snoozeOptions(now, 'Europe/London', () => 0.5)) {
			expect(option.at.getTime()).toBeGreaterThan(now.getTime());
		}
	});
});
