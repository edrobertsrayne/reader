import { and, desc, eq, lt, or } from 'drizzle-orm';
import { db } from './db/index.ts';
import { item, itemContent, type Item, type ItemContent } from './db/schema.ts';
import type { ExtractedArticle } from './extract.ts';

export const INBOX_PAGE_SIZE = 50;

export type InboxPage = {
	items: Item[];
	nextCursor: string | null;
};

function encodeCursor(row: Item): string {
	return `${row.enteredInboxAt.getTime()}_${row.id}`;
}

function decodeCursor(cursor: string): { at: Date; id: string } | null {
	const separator = cursor.indexOf('_');
	if (separator === -1) return null;

	const at = Number(cursor.slice(0, separator));
	const id = cursor.slice(separator + 1);
	if (!Number.isFinite(at) || !id) return null;

	return { at: new Date(at), id };
}

export function listInbox(userId: string, cursor?: string | null): InboxPage {
	const after = cursor ? decodeCursor(cursor) : null;
	const where = after
		? and(
				eq(item.userId, userId),
				eq(item.state, 'inbox'),
				or(
					lt(item.enteredInboxAt, after.at),
					and(eq(item.enteredInboxAt, after.at), lt(item.id, after.id))
				)
			)
		: and(eq(item.userId, userId), eq(item.state, 'inbox'));

	const rows = db
		.select()
		.from(item)
		.where(where)
		.orderBy(desc(item.enteredInboxAt), desc(item.id))
		.limit(INBOX_PAGE_SIZE + 1)
		.all();

	const hasMore = rows.length > INBOX_PAGE_SIZE;
	const items = hasMore ? rows.slice(0, INBOX_PAGE_SIZE) : rows;

	return {
		items,
		nextCursor: hasMore && items.length > 0 ? encodeCursor(items[items.length - 1]) : null
	};
}

export function getItemById(id: string): Item | null {
	return db.select().from(item).where(eq(item.id, id)).get() ?? null;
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
export function upsertSavedItem(userId: string, url: string, normalizedUrl: string): SavedItem {
	const now = new Date();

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
					savedAt: now,
					enteredInboxAt: now,
					state: 'inbox',
					snoozeUntil: null,
					doneReason: null,
					extractStatus: existing.extractStatus === 'failed' ? 'pending' : existing.extractStatus,
					extractError: existing.extractStatus === 'failed' ? null : existing.extractError,
					updatedAt: now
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
				title: '',
				savedAt: now,
				enteredInboxAt: now,
				state: 'inbox',
				progress: 0,
				extractStatus: 'pending',
				createdAt: now,
				updatedAt: now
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
				.set({ normalizedUrl: canonicalUrl, updatedAt: new Date() })
				.where(eq(item.id, current.id))
				.run();
			return current.id;
		}

		tx.update(item)
			.set({
				savedAt: current.savedAt ?? target.savedAt,
				enteredInboxAt: current.enteredInboxAt,
				state: 'inbox',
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
				updatedAt: new Date()
			})
			.where(eq(item.id, target.id))
			.run();
		tx.delete(item).where(eq(item.id, current.id)).run();

		return target.id;
	});
}

export function markItemRead(userId: string, itemId: string, read: boolean): void {
	db.update(item)
		.set({ readAt: read ? new Date() : null, updatedAt: new Date() })
		.where(and(eq(item.id, itemId), eq(item.userId, userId)))
		.run();
}

export function setItemProgress(userId: string, itemId: string, progress: number): void {
	const bounded = Math.min(1, Math.max(0, progress));
	db.update(item)
		.set({ progress: bounded, updatedAt: new Date() })
		.where(and(eq(item.id, itemId), eq(item.userId, userId)))
		.run();
}

export function updateExtracted(itemId: string, extracted: ExtractedArticle): void {
	const now = new Date();

	db.transaction((tx) => {
		tx.update(item)
			.set({
				title: extracted.title,
				author: extracted.byline,
				siteName: extracted.siteName,
				excerpt: extracted.excerpt,
				leadImageUrl: extracted.leadImage,
				wordCount: extracted.wordCount,
				publishedAt: extracted.publishedAt,
				extractStatus: 'ok',
				extractError: null,
				updatedAt: now
			})
			.where(eq(item.id, itemId))
			.run();

		tx.insert(itemContent)
			.values({
				itemId,
				html: extracted.contentHtml,
				text: extracted.text,
				extractor: extracted.extractor,
				extractedAt: now
			})
			.onConflictDoUpdate({
				target: itemContent.itemId,
				set: {
					html: extracted.contentHtml,
					text: extracted.text,
					extractor: extracted.extractor,
					extractedAt: now
				}
			})
			.run();
	});
}

export function markExtractFailed(itemId: string, message: string): void {
	db.update(item)
		.set({
			extractStatus: 'failed',
			extractError: message,
			updatedAt: new Date()
		})
		.where(eq(item.id, itemId))
		.run();
}

/** Marks an item as being re-rendered by "Try harder"; the reader polls while it is pending. */
export function markTryHarderPending(itemId: string): void {
	db.update(item)
		.set({ extractStatus: 'pending', extractError: null, updatedAt: new Date() })
		.where(eq(item.id, itemId))
		.run();
}

/** "Try harder" finished without a better result, so the existing content stays untouched. */
export function markTryHarderFinished(itemId: string): void {
	db.update(item)
		.set({ extractStatus: 'ok', extractError: null, updatedAt: new Date() })
		.where(eq(item.id, itemId))
		.run();
}

/** "Try harder" failed on an item that already has content; keep the article and explain. */
export function markTryHarderFailed(itemId: string, message: string): void {
	db.update(item)
		.set({
			extractStatus: 'ok',
			extractError: `Try harder failed: ${message}`,
			updatedAt: new Date()
		})
		.where(eq(item.id, itemId))
		.run();
}
