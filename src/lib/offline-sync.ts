import {
	OFFLINE_USER_KEY,
	deleteOfflineStore,
	openOfflineStore,
	type OfflineArticle,
	type OfflineStore
} from './offline-store.ts';
import type { Typography } from './server/db/schema.ts';

/** One request for changed article ids. Keeps each response small. */
export const SYNC_BATCH_SIZE = 20;

export type OfflineApi = (path: string) => Promise<Response>;

export type OfflineStorage = {
	getItem(key: string): string | null;
	setItem(key: string, value: string): void;
	removeItem(key: string): void;
};

export type SyncResult = { fetched: string[]; deleted: string[] };

/** Removes one user's database. Injected so tests can observe the deletion. */
export type OfflineDeleter = (userId: string) => Promise<void>;

type SyncOptions = {
	userId: string;
	store: OfflineStore;
	api: OfflineApi;
	storage: OfflineStorage;
	deleter?: OfflineDeleter;
};

type ServerItem = { id: string; version: number };
type OfflineListing = { typography: Typography; items: ServerItem[] };

/** The reader item fields the cache keeps, with times that may still be `Date`s. */
export type OfflineSourceItem = {
	id: string;
	url: string;
	title: string;
	author: string | null;
	siteName: string | null;
	sourceName: string | null;
	publishedAt: Date | number | null;
	savedAt: Date | number | null;
	wordCount: number | null;
	leadImageUrl: string | null;
	content: { html: string; extractor: string; extractedAt: Date | number } | null;
};

function ms(value: Date | number | null | undefined): number | null {
	if (value === null || value === undefined) return null;
	return value instanceof Date ? value.getTime() : value;
}

/**
 * Maps a saved reader item onto the cached shape. Unsaved items and items without extracted
 * content are not cacheable, so they return null. The version is `extractedAt`, not the item's
 * `updatedAt`, because progress and read changes bump `updatedAt` without changing the article.
 */
export function toOfflineArticle(item: OfflineSourceItem): OfflineArticle | null {
	const savedAt = ms(item.savedAt);
	if (savedAt === null || !item.content) return null;

	const extractedAt = ms(item.content.extractedAt);
	if (extractedAt === null) return null;

	return {
		id: item.id,
		url: item.url,
		title: item.title,
		author: item.author,
		siteName: item.siteName,
		sourceName: item.sourceName,
		publishedAt: ms(item.publishedAt),
		savedAt,
		wordCount: item.wordCount,
		leadImageUrl: item.leadImageUrl,
		extractor: item.content.extractor,
		html: item.content.html,
		version: extractedAt
	};
}

/** The pure diff behind a sync: what to fetch, and what to drop from the cache. */
export function planSync(
	cached: Map<string, number>,
	server: ServerItem[]
): { fetch: string[]; delete: string[] } {
	const onServer = new Map(server.map((item) => [item.id, item.version]));
	const fetch = server
		.filter((item) => cached.get(item.id) !== item.version)
		.map((item) => item.id);
	const remove = [...cached.keys()].filter((id) => !onServer.has(id));

	return { fetch, delete: remove };
}

function defaultStorage(): OfflineStorage {
	try {
		if (typeof localStorage !== 'undefined') return localStorage;
	} catch {
		// Private mode can throw on access; fall through to memory.
	}

	const values = new Map<string, string>();
	return {
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => void values.set(key, value),
		removeItem: (key) => void values.delete(key)
	};
}

const defaultApi: OfflineApi = (path) => fetch(path);

/**
 * Points the cache at `userId`, deleting another user's database first. Both the sync and the
 * write-through call this, so neither can leave a previous account's articles on disk. A failed
 * deletion is logged and still moves the pointer, so the next user can never read the old cache.
 */
export async function switchOfflineUser(
	userId: string,
	storage: OfflineStorage = defaultStorage(),
	deleter: OfflineDeleter = deleteOfflineStore
): Promise<void> {
	const previous = storage.getItem(OFFLINE_USER_KEY);
	if (previous && previous !== userId) {
		try {
			await deleter(previous);
		} catch (error) {
			console.warn('Could not delete the previous offline cache', error);
		}
	}

	storage.setItem(OFFLINE_USER_KEY, userId);
}

/**
 * Brings one user's cache up to date. A failed request (network, 401, 5xx) aborts quietly and
 * leaves the cache as it was, so a flaky connection never empties it.
 */
export async function syncOffline({
	userId,
	store,
	api,
	storage,
	deleter = deleteOfflineStore
}: SyncOptions): Promise<SyncResult> {
	const empty: SyncResult = { fetched: [], deleted: [] };

	try {
		await switchOfflineUser(userId, storage, deleter);

		const listing = await api('/api/offline');
		if (!listing.ok) return empty;

		const payload = (await listing.json()) as OfflineListing;
		if (!payload || !Array.isArray(payload.items)) return empty;

		const plan = planSync(await store.versions(), payload.items);
		const fetched: string[] = [];

		for (let start = 0; start < plan.fetch.length; start += SYNC_BATCH_SIZE) {
			const batch = plan.fetch.slice(start, start + SYNC_BATCH_SIZE);
			const response = await api(
				`/api/offline?ids=${batch.map((id) => encodeURIComponent(id)).join(',')}`
			);
			if (!response.ok) return { fetched, deleted: [] };

			const body = (await response.json()) as { articles?: OfflineArticle[] };
			const articles = Array.isArray(body.articles) ? body.articles : [];
			await store.putMany(articles);
			fetched.push(...batch);
		}

		if (plan.delete.length > 0) await store.deleteMany(plan.delete);
		if (payload.typography) await store.setTypography(payload.typography);

		return { fetched, deleted: plan.delete };
	} catch (error) {
		console.warn('Offline sync skipped', error);
		return empty;
	}
}

/**
 * Stores a just-opened article, so a later offline visit can render it without a sync. It
 * switches the user pointer through the same helper as the sync, because this runs before the
 * layout's onMount sync and would otherwise hide a previous user's database from its cleanup.
 */
export async function cacheOfflineArticle(
	userId: string,
	article: OfflineArticle,
	storage: OfflineStorage = defaultStorage(),
	deleter: OfflineDeleter = deleteOfflineStore
): Promise<void> {
	try {
		await switchOfflineUser(userId, storage, deleter);
	} catch (error) {
		console.warn('Could not record the offline user', error);
	}

	try {
		const store = await openOfflineStore(userId);
		try {
			await store.putMany([article]);
		} finally {
			store.close();
		}
	} catch (error) {
		console.warn('Could not cache the article offline', error);
	}
}

/**
 * Removes the cache on sign-out. The pointer goes first, so even a failed deletion cannot leave
 * the next session reading the previous user's articles.
 */
export async function clearOfflineCache(
	storage: OfflineStorage = defaultStorage(),
	deleter: (userId: string) => Promise<void> = deleteOfflineStore
): Promise<void> {
	try {
		const userId = storage.getItem(OFFLINE_USER_KEY);
		storage.removeItem(OFFLINE_USER_KEY);
		if (userId) await deleter(userId);
	} catch (error) {
		console.warn('Could not clear the offline cache', error);
	}

	currentUserId = null;
	synced = false;
}

let currentUserId: string | null = null;
let synced = false;
let running = false;
let listening = false;

/**
 * Syncs once per page session and again whenever the browser comes back online. Concurrent
 * calls and calls made while offline are ignored.
 */
export function startOfflineSync(userId: string): void {
	if (typeof window === 'undefined') return;

	if (currentUserId !== userId) {
		currentUserId = userId;
		synced = false;
	}

	if (!listening) {
		listening = true;
		window.addEventListener('online', () => {
			synced = false;
			void runSync();
		});
	}

	if (synced) return;
	void runSync();
}

async function runSync(): Promise<void> {
	const userId = currentUserId;
	if (!userId || running) return;
	if (typeof navigator !== 'undefined' && navigator.onLine === false) return;

	running = true;
	let store: OfflineStore | null = null;

	try {
		store = await openOfflineStore(userId);
		await syncOffline({ userId, store, api: defaultApi, storage: defaultStorage() });
		synced = true;
	} catch (error) {
		console.warn('Offline sync failed', error);
	} finally {
		store?.close();
		running = false;
	}
}
