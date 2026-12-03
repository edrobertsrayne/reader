/** Reading progress helpers shared by the reader page. */

function clamp(value: number, min: number, max: number): number {
	return Math.min(max, Math.max(min, value));
}

/** The read % for a scrollable element: scrollTop mapped onto 0..1. */
export function scrollProgress(
	scrollTop: number,
	scrollHeight: number,
	clientHeight: number
): number {
	const max = scrollHeight - clientHeight;
	return max > 0 ? clamp(scrollTop / max, 0, 1) : 0;
}

/** The scroll offset that shows a stored read %, or 0 when it cannot scroll. */
export function restoreScrollTop(
	progress: number,
	scrollHeight: number,
	clientHeight: number
): number {
	if (!Number.isFinite(progress) || progress <= 0) return 0;
	return clamp(progress, 0, 1) * Math.max(0, scrollHeight - clientHeight);
}
