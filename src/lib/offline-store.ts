import type { Typography } from './server/db/schema.ts';

/**
 * The article fields the offline reader needs. Times are epoch milliseconds so the value
 * round-trips through IndexedDB and JSON without a `Date` conversion.
 */
export type OfflineArticle = {
	id: string;
	url: string;
	title: string;
	author: string | null;
	siteName: string | null;
	sourceName: string | null;
	publishedAt: number | null;
	savedAt: number;
	wordCount: number | null;
	leadImageUrl: string | null;
	extractor: string;
	html: string;
	/** `item_content.extractedAt` in milliseconds; the sync refetches an article when it changes. */
	version: number;
};

/** A list row: everything but the article body. */
export type OfflineSummary = Omit<OfflineArticle, 'html'>;

/** The persistence surface the sync uses. The IndexedDB adapter and the test fake share it. */
export type OfflineStore = {
	versions(): Promise<Map<string, number>>;
	list(): Promise<OfflineSummary[]>;
	get(id: string): Promise<OfflineArticle | null>;
	putMany(articles: OfflineArticle[]): Promise<void>;
	deleteMany(ids: string[]): Promise<void>;
	getTypography(): Promise<Typography | null>;
	setTypography(typography: Typography): Promise<void>;
	close(): void;
};

/** One database per user, so switching accounts can never leak another user's saved articles. */
export const OFFLINE_DB_PREFIX = 'reader-offline:';

/** The user whose database the offline page should open. */
export const OFFLINE_USER_KEY = 'reader:offline-user';

const DB_VERSION = 1;
const ARTICLES_STORE = 'articles';
const META_STORE = 'meta';
const SAVED_AT_INDEX = 'savedAt';
const TYPOGRAPHY_KEY = 'typography';

export function offlineDbName(userId: string): string {
	return `${OFFLINE_DB_PREFIX}${userId}`;
}

function defaultFactory(): IDBFactory | null {
	try {
		return typeof indexedDB === 'undefined' ? null : indexedDB;
	} catch {
		return null;
	}
}

function warn(error: unknown): void {
	console.warn('Offline cache unavailable', error);
}

function requestResult<T>(request: IDBRequest<T>): Promise<T> {
	return new Promise((resolve, reject) => {
		request.onsuccess = () => resolve(request.result);
		request.onerror = () => reject(request.error ?? new Error('IndexedDB request failed'));
	});
}

function transactionDone(transaction: IDBTransaction): Promise<void> {
	return new Promise((resolve, reject) => {
		transaction.oncomplete = () => resolve();
		transaction.onerror = () =>
			reject(transaction.error ?? new Error('IndexedDB transaction failed'));
		transaction.onabort = () =>
			reject(transaction.error ?? new Error('IndexedDB transaction aborted'));
	});
}

/** Strips the body from a cached article, leaving the fields a list row shows. */
export function toOfflineSummary(article: OfflineArticle): OfflineSummary {
	return {
		id: article.id,
		url: article.url,
		title: article.title,
		author: article.author,
		siteName: article.siteName,
		sourceName: article.sourceName,
		publishedAt: article.publishedAt,
		savedAt: article.savedAt,
		wordCount: article.wordCount,
		leadImageUrl: article.leadImageUrl,
		extractor: article.extractor,
		version: article.version
	};
}

/** Newest save first, then id descending, matching the Saved view's order. */
function bySavedAtThenId(a: OfflineSummary, b: OfflineSummary): number {
	if (b.savedAt !== a.savedAt) return b.savedAt - a.savedAt;
	return a.id < b.id ? 1 : a.id > b.id ? -1 : 0;
}

function openDatabase(userId: string, factory: IDBFactory): Promise<IDBDatabase> {
	return new Promise((resolve, reject) => {
		const request = factory.open(offlineDbName(userId), DB_VERSION);

		request.onupgradeneeded = () => {
			const database = request.result;
			if (!database.objectStoreNames.contains(ARTICLES_STORE)) {
				const store = database.createObjectStore(ARTICLES_STORE, { keyPath: 'id' });
				store.createIndex(SAVED_AT_INDEX, 'savedAt');
			}
			if (!database.objectStoreNames.contains(META_STORE)) {
				database.createObjectStore(META_STORE, { keyPath: 'key' });
			}
		};
		request.onsuccess = () => resolve(request.result);
		request.onerror = () =>
			reject(request.error ?? new Error('Could not open the offline database'));
		request.onblocked = () => reject(new Error('The offline database is blocked'));
	});
}

function readAll(database: IDBDatabase): Promise<OfflineArticle[]> {
	const request = database
		.transaction(ARTICLES_STORE, 'readonly')
		.objectStore(ARTICLES_STORE)
		.getAll() as IDBRequest<OfflineArticle[]>;

	return requestResult(request);
}

function createIndexedDbStore(database: IDBDatabase): OfflineStore {
	return {
		async versions() {
			try {
				const rows = await readAll(database);
				return new Map(rows.map((row) => [row.id, row.version]));
			} catch (error) {
				warn(error);
				return new Map();
			}
		},

		async list() {
			try {
				const rows = await readAll(database);
				return rows.map(toOfflineSummary).sort(bySavedAtThenId);
			} catch (error) {
				warn(error);
				return [];
			}
		},

		async get(id) {
			try {
				const request = database
					.transaction(ARTICLES_STORE, 'readonly')
					.objectStore(ARTICLES_STORE)
					.get(id) as IDBRequest<OfflineArticle | undefined>;

				return (await requestResult(request)) ?? null;
			} catch (error) {
				warn(error);
				return null;
			}
		},

		async putMany(articles) {
			if (articles.length === 0) return;
			try {
				const transaction = database.transaction(ARTICLES_STORE, 'readwrite');
				const store = transaction.objectStore(ARTICLES_STORE);
				for (const article of articles) store.put(article);
				await transactionDone(transaction);
			} catch (error) {
				warn(error);
			}
		},

		async deleteMany(ids) {
			if (ids.length === 0) return;
			try {
				const transaction = database.transaction(ARTICLES_STORE, 'readwrite');
				const store = transaction.objectStore(ARTICLES_STORE);
				for (const id of ids) store.delete(id);
				await transactionDone(transaction);
			} catch (error) {
				warn(error);
			}
		},

		async getTypography() {
			try {
				const request = database
					.transaction(META_STORE, 'readonly')
					.objectStore(META_STORE)
					.get(TYPOGRAPHY_KEY) as IDBRequest<{ key: string; value: Typography } | undefined>;

				return (await requestResult(request))?.value ?? null;
			} catch (error) {
				warn(error);
				return null;
			}
		},

		async setTypography(typography) {
			try {
				const transaction = database.transaction(META_STORE, 'readwrite');
				transaction.objectStore(META_STORE).put({ key: TYPOGRAPHY_KEY, value: typography });
				await transactionDone(transaction);
			} catch (error) {
				warn(error);
			}
		},

		close() {
			database.close();
		}
	};
}

/**
 * A store that holds nothing. Used when the browser has no IndexedDB or refuses to open it
 * (private mode, disabled storage), so callers never have to guard every read.
 */
function createUnavailableStore(): OfflineStore {
	return {
		versions: () => Promise.resolve(new Map()),
		list: () => Promise.resolve([]),
		get: () => Promise.resolve(null),
		putMany: () => Promise.resolve(),
		deleteMany: () => Promise.resolve(),
		getTypography: () => Promise.resolve(null),
		setTypography: () => Promise.resolve(),
		close: () => {}
	};
}

export function createMemoryOfflineStore(): OfflineStore {
	const articles = new Map<string, OfflineArticle>();
	let typography: Typography | null = null;

	return {
		versions: () =>
			Promise.resolve(
				new Map([...articles.values()].map((article) => [article.id, article.version]))
			),
		list: () => Promise.resolve([...articles.values()].map(toOfflineSummary).sort(bySavedAtThenId)),
		get: (id) => {
			const article = articles.get(id);
			return Promise.resolve(article ? structuredClone(article) : null);
		},
		putMany: (batch) => {
			for (const article of batch) articles.set(article.id, structuredClone(article));
			return Promise.resolve();
		},
		deleteMany: (ids) => {
			for (const id of ids) articles.delete(id);
			return Promise.resolve();
		},
		getTypography: () => Promise.resolve(typography ? structuredClone(typography) : null),
		setTypography: (next) => {
			typography = structuredClone(next);
			return Promise.resolve();
		},
		close: () => {}
	};
}

/**
 * Opens the current user's offline database. Every failure is logged and turned into a store
 * that holds nothing, because offline support must never break online reading.
 */
export async function openOfflineStore(
	userId: string,
	factory: IDBFactory | null = defaultFactory()
): Promise<OfflineStore> {
	if (!factory) return createUnavailableStore();

	try {
		return createIndexedDbStore(await openDatabase(userId, factory));
	} catch (error) {
		warn(error);
		return createUnavailableStore();
	}
}

/** Deletes one user's cache. Called on sign-out and when a different user signs in. */
export async function deleteOfflineStore(
	userId: string,
	factory: IDBFactory | null = defaultFactory()
): Promise<void> {
	if (!factory) return;

	try {
		await new Promise<void>((resolve, reject) => {
			const request = factory.deleteDatabase(offlineDbName(userId));
			request.onsuccess = () => resolve();
			request.onerror = () =>
				reject(request.error ?? new Error('Could not delete the offline database'));
			// Another tab still holds the database open. The deletion runs when it closes; the
			// sign-out must not wait for that.
			request.onblocked = () => resolve();
		});
	} catch (error) {
		warn(error);
	}
}
