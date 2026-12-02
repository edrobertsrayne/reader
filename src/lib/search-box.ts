/**
 * Events used by the global `/` shortcut. The search page owns the input, so the shortcut can
 * focus it (or open the selected result from the input) without either side importing the other.
 */

export const FOCUS_SEARCH_EVENT = 'reader:focus-search';
export const OPEN_SEARCH_RESULT_EVENT = 'reader:open-search-result';

export function focusSearchBox(): void {
	window.dispatchEvent(new Event(FOCUS_SEARCH_EVENT));
}

export function openSelectedSearchResult(): void {
	window.dispatchEvent(new Event(OPEN_SEARCH_RESULT_EVENT));
}
