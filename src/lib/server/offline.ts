import { and, desc, eq, inArray, isNotNull } from 'drizzle-orm';
import type { OfflineArticle } from '../offline-store.ts';
import { db } from './db/index.ts';
import { item, itemContent } from './db/schema.ts';

export type OfflineVersion = { id: string; version: number };

/**
 * The saved articles that the cache can hold: saved items whose content row exists. A saved item
 * that failed to extract (or is still waiting) has no content row, so it cannot be read offline.
 * `version` is `item_content.extractedAt`, which only moves when the article itself is re-extracted.
 */
export function listOfflineVersions(userId: string): OfflineVersion[] {
	return db
		.select({ id: item.id, extractedAt: itemContent.extractedAt })
		.from(item)
		.innerJoin(itemContent, eq(itemContent.itemId, item.id))
		.where(and(eq(item.userId, userId), isNotNull(item.savedAt)))
		.orderBy(desc(item.savedAt), desc(item.id))
		.all()
		.map((row) => ({ id: row.id, version: row.extractedAt.getTime() }));
}

/** The full articles for the given ids, limited to the caller's saved items. */
export function getOfflineArticles(userId: string, ids: string[]): OfflineArticle[] {
	if (ids.length === 0) return [];

	return db
		.select({ item, content: itemContent })
		.from(item)
		.innerJoin(itemContent, eq(itemContent.itemId, item.id))
		.where(and(eq(item.userId, userId), isNotNull(item.savedAt), inArray(item.id, ids)))
		.all()
		.map(({ item: row, content }) => ({
			id: row.id,
			url: row.url,
			title: row.title,
			author: row.author,
			siteName: row.siteName,
			sourceName: row.sourceName,
			publishedAt: row.publishedAt ? row.publishedAt.getTime() : null,
			savedAt: row.savedAt ? row.savedAt.getTime() : 0,
			wordCount: row.wordCount,
			leadImageUrl: row.leadImageUrl,
			extractor: content.extractor,
			html: content.html,
			version: content.extractedAt.getTime()
		}));
}
