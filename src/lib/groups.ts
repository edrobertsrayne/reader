/**
 * Splits the loaded list into the Pinned, Today and Earlier sections shown above the rows.
 *
 * The function is pure so the server and the UI can agree on boundaries: pinned items always come
 * first, then items entered in the inbox on the same local calendar day as `now` (in the user's
 * timezone when one is stored, otherwise the browser's). Input order is preserved inside each
 * group, and groups with no rows are omitted.
 */

export type GroupKey = 'pinned' | 'today' | 'earlier';

export type GroupLabel = 'Pinned' | 'Today' | 'Earlier';

export type ItemGroup<T> = {
	key: GroupKey;
	label: GroupLabel;
	items: T[];
	count: number;
};

type Groupable = {
	pinned: boolean;
	enteredInboxAt: Date | string;
};

export type GroupOptions<T> = {
	now?: Date;
	timeZone?: string | null;
	/** Gives pinned rows their own first group. Turn off where every row is pinned or order is by time. Default true. */
	pinnedFirst?: boolean;
	/** The time a row is grouped and ordered by; defaults to `enteredInboxAt`. The Done view uses `doneAt`. */
	timeOf?: (item: T) => Date | string | null;
};

const LABELS: Record<GroupKey, GroupLabel> = {
	pinned: 'Pinned',
	today: 'Today',
	earlier: 'Earlier'
};

const ORDER: GroupKey[] = ['pinned', 'today', 'earlier'];

function localDayKey(date: Date): string {
	const month = (date.getMonth() + 1).toString().padStart(2, '0');
	const day = date.getDate().toString().padStart(2, '0');
	return `${date.getFullYear()}-${month}-${day}`;
}

/** A calendar-day key in `timeZone`; falls back to the runtime's timezone for missing or bad values. */
export function calendarDayKey(date: Date, timeZone?: string | null): string {
	if (!timeZone) return localDayKey(date);

	try {
		const parts = new Intl.DateTimeFormat('en-US', {
			timeZone,
			year: 'numeric',
			month: '2-digit',
			day: '2-digit'
		}).formatToParts(date);
		const value = (type: Intl.DateTimeFormatPartTypes) =>
			parts.find((part) => part.type === type)?.value ?? '';

		const year = value('year');
		const month = value('month');
		const day = value('day');
		if (!year || !month || !day) return localDayKey(date);

		return `${year}-${month}-${day}`;
	} catch {
		return localDayKey(date);
	}
}

export function groupItems<T extends Groupable>(
	items: readonly T[],
	options: GroupOptions<T> = {}
): ItemGroup<T>[] {
	const now = options.now ?? new Date();
	const todayKey = calendarDayKey(now, options.timeZone);
	const pinnedFirst = options.pinnedFirst ?? true;
	const groups: Record<GroupKey, T[]> = { pinned: [], today: [], earlier: [] };

	for (const item of items) {
		if (pinnedFirst && item.pinned) {
			groups.pinned.push(item);
			continue;
		}

		const time = options.timeOf?.(item) ?? item.enteredInboxAt;
		const entered = time instanceof Date ? time : new Date(time);
		if (Number.isNaN(entered.getTime())) {
			groups.earlier.push(item);
			continue;
		}

		// Anything not before today counts as Today: a row stamped after `now` (client and server
		// clocks disagree) must not drop below older rows and break the server's order.
		if (calendarDayKey(entered, options.timeZone) >= todayKey) groups.today.push(item);
		else groups.earlier.push(item);
	}

	return ORDER.filter((key) => groups[key].length > 0).map((key) => ({
		key,
		label: LABELS[key],
		items: groups[key],
		count: groups[key].length
	}));
}
