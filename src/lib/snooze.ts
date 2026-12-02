/**
 * Snooze presets, computed in the owner's IANA timezone through `Intl`. The maths is zone-aware:
 * local wall-clock times (08:00, Saturday, Monday) are converted to instants with the offset in
 * force on that date, so daylight-saving transitions never shift the hour.
 */

export type SnoozePreset = 'later' | 'tomorrow' | 'weekend' | 'next-week' | 'someday';

export const SNOOZE_PRESETS: SnoozePreset[] = [
	'later',
	'tomorrow',
	'weekend',
	'next-week',
	'someday'
];

export function isIanaTimeZone(value: string): boolean {
	try {
		new Intl.DateTimeFormat('en-US', { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

type CivilParts = {
	year: number;
	month: number;
	day: number;
	hour: number;
	minute: number;
	second: number;
};

const formatters = new Map<string, Intl.DateTimeFormat>();

function formatter(timeZone: string): Intl.DateTimeFormat {
	const cached = formatters.get(timeZone);
	if (cached) return cached;

	const created = new Intl.DateTimeFormat('en-US', {
		timeZone,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit',
		hour: '2-digit',
		minute: '2-digit',
		second: '2-digit',
		hourCycle: 'h23'
	});
	formatters.set(timeZone, created);
	return created;
}

function civilParts(instant: Date, timeZone: string): CivilParts {
	const values: Record<string, number> = {};
	for (const part of formatter(timeZone).formatToParts(instant)) {
		if (part.type !== 'literal') values[part.type] = Number(part.value);
	}

	return {
		year: values.year,
		month: values.month,
		day: values.day,
		// Some ICU versions render midnight as hour 24 even with h23.
		hour: values.hour === 24 ? 0 : values.hour,
		minute: values.minute,
		second: values.second
	};
}

/** How far ahead of UTC the zone is at the given instant, in milliseconds. */
function zoneOffset(instantMs: number, timeZone: string): number {
	const whole = Math.floor(instantMs / 1000) * 1000;
	const parts = civilParts(new Date(whole), timeZone);

	return (
		Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - whole
	);
}

/** The instant at which the zone's wall clock reads the given civil time. */
function instantFromCivil(parts: CivilParts, timeZone: string): Date {
	const guess = Date.UTC(
		parts.year,
		parts.month - 1,
		parts.day,
		parts.hour,
		parts.minute,
		parts.second
	);
	const firstOffset = zoneOffset(guess, timeZone);
	let instant = guess - firstOffset;
	const secondOffset = zoneOffset(instant, timeZone);
	if (secondOffset !== firstOffset) instant = guess - secondOffset;

	return new Date(instant);
}

/** Adds days and hours to a civil date; the calendar carries the overflow itself. */
function addCivil(parts: CivilParts, days: number, hours = 0): CivilParts {
	const date = new Date(
		Date.UTC(
			parts.year,
			parts.month - 1,
			parts.day + days,
			parts.hour + hours,
			parts.minute,
			parts.second
		)
	);

	return {
		year: date.getUTCFullYear(),
		month: date.getUTCMonth() + 1,
		day: date.getUTCDate(),
		hour: date.getUTCHours(),
		minute: date.getUTCMinutes(),
		second: date.getUTCSeconds()
	};
}

/** 0 = Sunday, 6 = Saturday. */
function weekdayOf(parts: CivilParts): number {
	return new Date(Date.UTC(parts.year, parts.month - 1, parts.day)).getUTCDay();
}

function morning(parts: CivilParts, days: number): CivilParts {
	return { ...addCivil(parts, days), hour: 8, minute: 0, second: 0 };
}

/**
 * The instant a preset snoozes to. `random` is injectable so "someday" is testable; it must return
 * a number in [0, 1).
 */
export function snoozeTime(
	preset: SnoozePreset,
	now: Date,
	timezone: string,
	random: () => number = Math.random
): Date {
	const local = civilParts(now, timezone);

	switch (preset) {
		case 'later': {
			if (local.hour * 60 + local.minute >= 18 * 60) {
				return instantFromCivil(morning(local, 1), timezone);
			}

			const plusThree = civilParts(new Date(now.getTime() + 3 * 60 * 60 * 1000), timezone);
			const rounded =
				plusThree.minute > 0 || plusThree.second > 0 ? addCivil(plusThree, 0, 1) : plusThree;

			return instantFromCivil({ ...rounded, minute: 0, second: 0 }, timezone);
		}

		case 'tomorrow':
			return instantFromCivil(morning(local, 1), timezone);

		case 'weekend': {
			const weekday = weekdayOf(local);
			const days = weekday === 6 ? 7 : weekday === 0 ? 6 : 6 - weekday;
			return instantFromCivil(morning(local, days), timezone);
		}

		case 'next-week': {
			const weekday = weekdayOf(local);
			const isoWeekday = weekday === 0 ? 7 : weekday;
			const days = (8 - isoWeekday) % 7 || 7;
			return instantFromCivil(morning(local, days), timezone);
		}

		case 'someday': {
			const sample = Math.min(0.999_999, Math.max(0, random()));
			const days = 30 + Math.floor(sample * 61);
			return instantFromCivil(morning(local, days), timezone);
		}
	}
}

export type SnoozeOption = { preset: SnoozePreset; at: Date };

export function snoozeOptions(
	now: Date,
	timezone: string,
	random: () => number = Math.random
): SnoozeOption[] {
	return SNOOZE_PRESETS.map((preset) => ({
		preset,
		at: snoozeTime(preset, now, timezone, random)
	}));
}
