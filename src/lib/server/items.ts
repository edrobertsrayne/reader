import { and, count, desc, eq, isNotNull, isNull, lt, or, sql, type SQL } from 'drizzle-orm';
import { tryNormalizeUrl } from '#lib/url.ts';
import { now } from './clock.ts';
import { db } from './db/index.ts';
import {
	feed,
	feedSeen,
	item,
	itemContent,
	undo,
	type Item,
	type ItemContent,
	type UndoRow
} from './db/schema.ts';
import type { ExtractedArticle } from './extract.ts';

export const INBOX_PAGE_SIZE = 50;

export type ListView = 'inbox' | 'saved' | 'done' | 'pinned' | 'all';

export const LIST_VIEWS: ListView[] = ['inbox', 'saved', 'done', 'pinned', 'all'];

export function parseListView(value: string | null | undefined): ListView {
	return LIST_VIEWS.includes(value as ListView) ? (value as ListView) : 'inbox';
}

/** Narrows a list to new (never opened), feed or saved items. */
export type ListFilter = 'all' | 'new' | 'feeds' | 'saved';

export const LIST_FILTERS: ListFilter[] = ['all', 'new', 'feeds', 'saved'];

export function parseListFilter(value: string | null | undefined): ListFilter {
	return LIST_FILTERS.includes(value as ListFilter) ? (value as ListFilter) : 'all';
}

export function filterCondition(filter: ListFilter): SQL | undefined {
	switch (filter) {
		case 'all':
			return undefined;
		case 'new':
			return isNull(item.readAt);
		case 'feeds':
			return isNotNull(item.feedId);
		case 'saved':
			return isNotNull(item.savedAt);
	}
}

export type ListCounts = Record<ListFilter, number>;

export type ViewCounts = Record<ListView, number>;

/** How many items each sidebar view holds, in one query across every state. */
export function countViewItems(userId: string): ViewCounts {
	const row = db
		.select({
			inbox: sql<number>`coalesce(sum(${item.state} = 'inbox'), 0)`,
			saved: sql<number>`coalesce(sum(${item.savedAt} is not null), 0)`,
			done: sql<number>`coalesce(sum(${item.state} = 'done'), 0)`,
			pinned: sql<number>`coalesce(sum(${item.pinned}), 0)`,
			all: count()
		})
		.from(item)
		.where(eq(item.userId, userId))
		.get();

	return {
		inbox: Number(row?.inbox ?? 0),
		saved: Number(row?.saved ?? 0),
		done: Number(row?.done ?? 0),
		pinned: Number(row?.pinned ?? 0),
		all: Number(row?.all ?? 0)
	};
}

/** How many items each filter leaves in a view or a feed, in one query. */
export function countListItems(
	userId: string,
	source: { view: ListView } | { feedId: string }
): ListCounts {
	const scope = 'feedId' in source ? eq(item.feedId, source.feedId) : viewFilter(source.view);
	const row = db
		.select({
			all: count(),
			new: sql<number>`coalesce(sum(${item.readAt} is null), 0)`,
			feeds: sql<number>`coalesce(sum(${item.feedId} is not null), 0)`,
			saved: sql<number>`coalesce(sum(${item.savedAt} is not null), 0)`
		})
		.from(item)
		.where(and(eq(item.userId, userId), scope))
		.get();

	return {
		all: row?.all ?? 0,
		new: Number(row?.new ?? 0),
		feeds: Number(row?.feeds ?? 0),
		saved: Number(row?.saved ?? 0)
	};
}

export type InboxPage = {
	items: Item[];
	nextCursor: string | null;
};

type Cursor = { at: Date; id: string };

function encodeCursor(row: Item, sortAt: Date): string {
	return `${sortAt.getTime()}_${row.id}`;
}

function decodeCursor(cursor: string): Cursor | null {
	const separator = cursor.indexOf('_');
	if (separator === -1) return null;

	const at = Number(cursor.slice(0, separator));
	const id = cursor.slice(separator + 1);
	if (!Number.isFinite(at) || !id) return null;

	return { at: new Date(at), id };
}

function viewFilter(view: ListView) {
	switch (view) {
		case 'inbox':
			return eq(item.state, 'inbox');
		case 'saved':
			return isNotNull(item.savedAt);
		case 'done':
			return eq(item.state, 'done');
		case 'pinned':
			return eq(item.pinned, true);
		case 'all':
			return undefined;
	}
}

/** The column a view is ordered by, mirroring the visible list. */
function viewSort(view: ListView) {
	return view === 'done' ? item.doneAt : item.enteredInboxAt;
}

function sortTime(row: Item, view: ListView): Date {
	if (view === 'done') return row.doneAt ?? row.enteredInboxAt;
	return row.enteredInboxAt;
}

export function listItems(
	userId: string,
	view: ListView = 'inbox',
	cursor?: string | null,
	listFilter: ListFilter = 'all'
): InboxPage {
	const sort = viewSort(view);
	const after = cursor ? decodeCursor(cursor) : null;
	const filters = [eq(item.userId, userId)];

	const scope = viewFilter(view);
	if (scope) filters.push(scope);

	const narrow = filterCondition(listFilter);
	if (narrow) filters.push(narrow);

	if (after) {
		filters.push(or(lt(sort, after.at), and(eq(sort, after.at), lt(item.id, after.id)))!);
	}

	const rows = db
		.select()
		.from(item)
		.where(and(...filters))
		.orderBy(desc(sort), desc(item.id))
		.limit(INBOX_PAGE_SIZE + 1)
		.all();

	const hasMore = rows.length > INBOX_PAGE_SIZE;
	const items = hasMore ? rows.slice(0, INBOX_PAGE_SIZE) : rows;

	return {
		items,
		nextCursor:
			hasMore && items.length > 0
				? encodeCursor(items[items.length - 1], sortTime(items[items.length - 1], view))
				: null
	};
}

export function getItemById(id: string): Item | null {
	return db.select().from(item).where(eq(item.id, id)).get() ?? null;
}

/** Finds the row that owns a normalized URL, used before a feed entry's canonical is applied. */
export function findItemByNormalizedUrl(userId: string, normalizedUrl: string): Item | null {
	return (
		db
			.select()
			.from(item)
			.where(and(eq(item.userId, userId), eq(item.normalizedUrl, normalizedUrl)))
			.get() ?? null
	);
}

/**
 * True when the user already has this URL saved. An unsaved feed entry does not count: saving it
 * moves the same row to the inbox, exactly like the normal save flow.
 */
export function isUrlSaved(userId: string, input: string): boolean {
	const normalizedUrl = tryNormalizeUrl(input);
	if (!normalizedUrl) return false;

	const row = findItemByNormalizedUrl(userId, normalizedUrl);
	return row !== null && row.savedAt !== null;
}

/** Deletes one item and its content; snapshots that reference it keep their serialized data. */
export function deleteItemById(itemId: string): void {
	db.delete(item).where(eq(item.id, itemId)).run();
}

type DbExecutor = Pick<typeof db, 'insert'>;

/** Skips a feed entry on later polls once its page canonical matched an existing item. */
export function rememberFeedEntry(
	feedId: string,
	guid: string | null,
	normalizedUrl: string,
	executor: DbExecutor = db
): void {
	executor
		.insert(feedSeen)
		.values({ feedId, guid, normalizedUrl, createdAt: now() })
		.onConflictDoNothing()
		.run();
}

function undoReferencesItem(rows: UndoRow[], itemId: string): boolean {
	return rows.some((row) =>
		row.kind === 'item'
			? row.id === itemId
			: row.kind === 'deleted-item'
				? row.item.id === itemId
				: row.keptItemIds.includes(itemId)
	);
}

/**
 * Permanently removes one of the user's items. A feed entry is remembered so the next poll does
 * not insert it again, and an undo snapshot that could resurrect the row is cleared.
 */
export function deleteItemForUser(userId: string, itemId: string): boolean {
	return db.transaction((tx) => {
		const row = tx
			.select()
			.from(item)
			.where(and(eq(item.id, itemId), eq(item.userId, userId)))
			.get();
		if (!row) return false;

		if (row.feedId) {
			// feed_seen has an FK with cascade; items kept after an unsubscribe have no feed.
			const ownedFeed = tx
				.select({ id: feed.id })
				.from(feed)
				.where(and(eq(feed.id, row.feedId), eq(feed.userId, userId)))
				.get();
			if (ownedFeed) rememberFeedEntry(row.feedId, row.guid, row.normalizedUrl, tx);
		}

		tx.delete(item)
			.where(and(eq(item.id, itemId), eq(item.userId, userId)))
			.run();

		const saved = tx.select().from(undo).where(eq(undo.userId, userId)).get();
		if (saved && undoReferencesItem(saved.rows, itemId)) {
			tx.delete(undo).where(eq(undo.userId, userId)).run();
		}

		return true;
	});
}

/** The inbox row after `afterId` in list order, used when the reader finishes an article. */
export function nextInboxItem(userId: string, afterId: string): Item | null {
	const current = db
		.select()
		.from(item)
		.where(and(eq(item.id, afterId), eq(item.userId, userId)))
		.get();

	const filters = [eq(item.userId, userId), eq(item.state, 'inbox')];
	if (current) {
		filters.push(
			or(
				lt(item.enteredInboxAt, current.enteredInboxAt),
				and(eq(item.enteredInboxAt, current.enteredInboxAt), lt(item.id, current.id))
			)!
		);
	}

	return (
		db
			.select()
			.from(item)
			.where(and(...filters))
			.orderBy(desc(item.enteredInboxAt), desc(item.id))
			.limit(1)
			.get() ?? null
	);
}

export type ReaderItem = Item & { content: ItemContent | null };

export function getReaderItem(userId: string, id: string): ReaderItem | null {
	const row = db
		.select({ item, content: itemContent })
		.from(item)
		.leftJoin(itemContent, eq(itemContent.itemId, item.id))
		.where(and(eq(item.id, id), eq(item.userId, userId)))
		.get();

	if (!row) return null;
	return { ...row.item, content: row.content ?? null };
}

export type SavedItem = { item: Item; created: boolean };

/** Inserts a saved article or moves an existing one back to the top of the inbox. */
export function upsertSavedItem(
	userId: string,
	url: string,
	normalizedUrl: string,
	pageTitle?: string | null
): SavedItem {
	const at = now();
	const probedTitle = pageTitle?.trim() ?? '';

	return db.transaction((tx) => {
		const existing = tx
			.select()
			.from(item)
			.where(and(eq(item.userId, userId), eq(item.normalizedUrl, normalizedUrl)))
			.get();

		if (existing) {
			const updated = tx
				.update(item)
				.set({
					savedAt: at,
					enteredInboxAt: at,
					state: 'inbox',
					snoozeUntil: null,
					doneReason: null,
					doneAt: null,
					title: existing.title.trim() ? existing.title : probedTitle,
					extractStatus: existing.extractStatus === 'failed' ? 'pending' : existing.extractStatus,
					extractError: existing.extractStatus === 'failed' ? null : existing.extractError,
					updatedAt: at
				})
				.where(eq(item.id, existing.id))
				.returning()
				.get();

			return { item: updated, created: false };
		}

		const inserted = tx
			.insert(item)
			.values({
				id: crypto.randomUUID(),
				userId,
				url,
				normalizedUrl,
				title: probedTitle,
				savedAt: at,
				enteredInboxAt: at,
				state: 'inbox',
				progress: 0,
				extractStatus: 'pending',
				createdAt: at,
				updatedAt: at
			})
			.returning()
			.get();

		return { item: inserted, created: true };
	});
}

/**
 * Applies a page's canonical URL after fetching. When another item already owns that URL the two
 * are merged: the newer save moves the existing row to the top and the duplicate is removed.
 */
export function applyCanonicalUrl(
	userId: string,
	itemId: string,
	canonicalUrl: string
): string | null {
	const at = now();

	return db.transaction((tx) => {
		const current = tx
			.select()
			.from(item)
			.where(and(eq(item.id, itemId), eq(item.userId, userId)))
			.get();
		if (!current) return null;
		if (current.normalizedUrl === canonicalUrl) return current.id;

		const target = tx
			.select()
			.from(item)
			.where(and(eq(item.userId, userId), eq(item.normalizedUrl, canonicalUrl)))
			.get();

		if (!target) {
			tx.update(item)
				.set({ normalizedUrl: canonicalUrl, updatedAt: at })
				.where(eq(item.id, current.id))
				.run();
			return current.id;
		}

		tx.update(item)
			.set({
				savedAt: current.savedAt ?? target.savedAt,
				enteredInboxAt: current.enteredInboxAt,
				state: 'inbox',
				snoozeUntil: null,
				doneReason: null,
				doneAt: null,
				readAt: current.readAt ?? target.readAt,
				progress: Math.max(current.progress, target.progress),
				title: target.title || current.title,
				author: target.author ?? current.author,
				siteName: target.siteName ?? current.siteName,
				excerpt: target.excerpt ?? current.excerpt,
				leadImageUrl: target.leadImageUrl ?? current.leadImageUrl,
				wordCount: target.wordCount ?? current.wordCount,
				extractStatus:
					target.extractStatus === 'pending' ? current.extractStatus : target.extractStatus,
				updatedAt: at
			})
			.where(eq(item.id, target.id))
			.run();
		tx.delete(item).where(eq(item.id, current.id)).run();

		return target.id;
	});
}

export function markItemRead(userId: string, itemId: string, read: boolean): void {
	const at = now();
	db.update(item)
		.set({ readAt: read ? at : null, updatedAt: at })
		.where(and(eq(item.id, itemId), eq(item.userId, userId)))
		.run();
}

export function setItemProgress(userId: string, itemId: string, progress: number): void {
	const bounded = Math.min(1, Math.max(0, progress));
	db.update(item)
		.set({ progress: bounded, updatedAt: now() })
		.where(and(eq(item.id, itemId), eq(item.userId, userId)))
		.run();
}

export function updateExtracted(itemId: string, extracted: ExtractedArticle): void {
	const at = now();

	db.transaction((tx) => {
		tx.update(item)
			.set({
				title: extracted.title,
				author: extracted.byline,
				siteName: extracted.siteName,
				excerpt: extracted.excerpt,
				leadImageUrl: extracted.leadImage,
				wordCount: extracted.wordCount,
				// Keep the feed's publication date when the article page does not declare one.
				publishedAt: extracted.publishedAt ?? undefined,
				extractStatus: 'ok',
				extractError: null,
				updatedAt: at
			})
			.where(eq(item.id, itemId))
			.run();

		tx.insert(itemContent)
			.values({
				itemId,
				html: extracted.contentHtml,
				text: extracted.text,
				extractor: extracted.extractor,
				extractedAt: at
			})
			.onConflictDoUpdate({
				target: itemContent.itemId,
				set: {
					html: extracted.contentHtml,
					text: extracted.text,
					extractor: extracted.extractor,
					extractedAt: at
				}
			})
			.run();
	});
}

export function markExtractFailed(itemId: string, message: string): void {
	const row = getItemById(itemId);
	const hasFeedSummary = row?.feedId
		? Boolean(
				db
					.select({ itemId: itemContent.itemId })
					.from(itemContent)
					.where(eq(itemContent.itemId, itemId))
					.get()
			)
		: false;

	db.update(item)
		.set(
			hasFeedSummary
				? {
						// The feed's own summary is still readable; keep it and explain the extraction miss.
						extractStatus: 'ok',
						extractError: `Couldn't extract the full article (${message}). Showing the feed summary.`,
						updatedAt: now()
					}
				: { extractStatus: 'failed', extractError: message, updatedAt: now() }
		)
		.where(eq(item.id, itemId))
		.run();
}

/** Marks an item as being re-rendered by "Try harder"; the reader polls while it is pending. */
export function markTryHarderPending(itemId: string): void {
	db.update(item)
		.set({ extractStatus: 'pending', extractError: null, updatedAt: now() })
		.where(eq(item.id, itemId))
		.run();
}

/** "Try harder" finished without a better result, so the existing content stays untouched. */
export function markTryHarderFinished(itemId: string): void {
	db.update(item)
		.set({ extractStatus: 'ok', extractError: null, updatedAt: now() })
		.where(eq(item.id, itemId))
		.run();
}

/** "Try harder" failed on an item that already has content; keep the article and explain. */
export function markTryHarderFailed(itemId: string, message: string): void {
	db.update(item)
		.set({
			extractStatus: 'ok',
			extractError: `Try harder failed: ${message}`,
			updatedAt: now()
		})
		.where(eq(item.id, itemId))
		.run();
}
