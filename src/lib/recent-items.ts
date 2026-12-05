/**
 * The articles most recently opened in the reader, shown at the top of the command palette. Kept in
 * localStorage because it is a per-device convenience; the server has no business storing it.
 */

/** localStorage key holding the recent items, newest first. */
export const RECENT_ITEMS_KEY = 'reader:recent-items';

/** How many articles the palette offers. */
export const RECENT_ITEMS_LIMIT = 5;

export type RecentItem = { id: string; title: string; sourceName: string | null };

/** Storage surface used by the store. Injectable so tests never touch the real localStorage. */
export type RecentItemsStorage = {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
};

function defaultStorage(): RecentItemsStorage | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

function isRecentItem(value: unknown): value is RecentItem {
	if (!value || typeof value !== 'object') return false;

	const item = value as { id?: unknown; title?: unknown; sourceName?: unknown };
	return (
		typeof item.id === 'string' &&
		item.id.length > 0 &&
		typeof item.title === 'string' &&
		(item.sourceName === null || typeof item.sourceName === 'string')
	);
}

/** The stored items, newest first, at most `RECENT_ITEMS_LIMIT`. Corrupt or blocked storage is empty. */
export function getRecentItems(
	storage: RecentItemsStorage | null = defaultStorage()
): RecentItem[] {
	if (!storage) return [];

	try {
		const raw = storage.getItem(RECENT_ITEMS_KEY);
		if (!raw) return [];

		const parsed: unknown = JSON.parse(raw);
		if (!Array.isArray(parsed)) return [];

		const seen = new Set<string>();
		const items: RecentItem[] = [];
		for (const entry of parsed) {
			if (!isRecentItem(entry) || seen.has(entry.id)) continue;

			seen.add(entry.id);
			items.push({ id: entry.id, title: entry.title, sourceName: entry.sourceName });
			if (items.length === RECENT_ITEMS_LIMIT) break;
		}

		return items;
	} catch {
		return [];
	}
}

/** Puts an article at the front, moving an existing entry rather than duplicating it. */
export function recordRecentItem(
	item: RecentItem,
	storage: RecentItemsStorage | null = defaultStorage()
): void {
	if (!storage || !isRecentItem(item)) return;

	try {
		const next = [item, ...getRecentItems(storage).filter((entry) => entry.id !== item.id)].slice(
			0,
			RECENT_ITEMS_LIMIT
		);
		storage.setItem(RECENT_ITEMS_KEY, JSON.stringify(next));
	} catch {
		// Storage can be full or blocked; recents are a convenience the app does not depend on.
	}
}
