const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** Compact relative time for inbox rows: "now", "5m", "3h", "2d", then a short date. */
export function relativeTime(value: Date | string): string {
	const date = value instanceof Date ? value : new Date(value);
	const elapsed = Date.now() - date.getTime();

	if (elapsed < MINUTE) return 'now';
	if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`;
	if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`;
	if (elapsed < 7 * DAY) return `${Math.floor(elapsed / DAY)}d`;

	return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(date);
}

/** Rounded reading time in minutes, at about 200 words per minute. */
export function readingTime(wordCount: number | null): string {
	if (!wordCount || wordCount <= 0) return '';
	return `${Math.max(1, Math.round(wordCount / 200))} min`;
}

export function hostname(url: string): string {
	try {
		return new URL(url).hostname.replace(/^www\./, '');
	} catch {
		return url;
	}
}

/** Whether an item's `url` is a page that can be opened. Email items use a `mid:` URI instead. */
export function hasOriginal(url: string): boolean {
	return /^https?:\/\//i.test(url);
}

export function initial(value: string): string {
	return value.trim().charAt(0).toUpperCase() || '·';
}
