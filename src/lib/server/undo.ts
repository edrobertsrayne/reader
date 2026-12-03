import { and, eq, inArray } from 'drizzle-orm';
import { hasOriginal } from '#lib/format.ts';
import { now } from './clock.ts';
import { db } from './db/index.ts';
import { feed, inboundBlock, item, itemContent, undo, type UndoRow } from './db/schema.ts';

/** How long an undo token stays valid. One level, replaced by every new action. */
export const UNDO_WINDOW_MS = 8_000;

export type UndoOutcome = {
	/** How many rows were restored. */
	restored: number;
	/** Deleted feed items that came back without their content and need re-extraction. */
	reextract: string[];
	/** Restored feeds; the caller schedules their next poll. */
	feedIds: string[];
};

export function recordUndo(userId: string, rows: UndoRow[]): string {
	const at = now();
	const token = crypto.randomUUID();

	db.insert(undo)
		.values({
			userId,
			token,
			rows,
			createdAt: at,
			expiresAt: new Date(at.getTime() + UNDO_WINDOW_MS)
		})
		.onConflictDoUpdate({
			target: undo.userId,
			set: {
				token,
				rows,
				createdAt: at,
				expiresAt: new Date(at.getTime() + UNDO_WINDOW_MS)
			}
		})
		.run();

	return token;
}

function dateOrNull(value: number | null): Date | null {
	return value === null ? null : new Date(value);
}

/**
 * Restores the most recent snapshot when the token is the latest and still fresh. Without a token
 * (the `z` shortcut after a reload) the latest snapshot is used.
 */
export function undoLast(userId: string, token?: string): UndoOutcome {
	return db.transaction((tx) => {
		const saved = tx.select().from(undo).where(eq(undo.userId, userId)).get();
		const outcome: UndoOutcome = { restored: 0, reextract: [], feedIds: [] };
		if (!saved) return outcome;

		const expired = saved.expiresAt.getTime() <= now().getTime();
		const stale = token !== undefined && token !== saved.token;
		if (expired || stale) {
			if (expired) tx.delete(undo).where(eq(undo.userId, userId)).run();
			return outcome;
		}

		const at = now();
		for (const row of saved.rows) {
			if (row.kind === 'feed') {
				const snapshot = row.feed;
				const inserted = tx
					.insert(feed)
					.values({
						id: snapshot.id,
						userId,
						kind: snapshot.kind,
						url: snapshot.url,
						siteUrl: snapshot.siteUrl,
						title: snapshot.title,
						customTitle: snapshot.customTitle,
						faviconPng:
							snapshot.faviconPng === null ? null : Buffer.from(snapshot.faviconPng, 'base64'),
						autoDoneDays: snapshot.autoDoneDays,
						etag: snapshot.etag,
						lastModified: snapshot.lastModified,
						lastPolledAt: dateOrNull(snapshot.lastPolledAt),
						nextPollAt: dateOrNull(snapshot.nextPollAt),
						errorCount: snapshot.errorCount,
						lastError: snapshot.lastError,
						createdAt: new Date(snapshot.createdAt),
						updatedAt: new Date(snapshot.updatedAt)
					})
					.onConflictDoNothing()
					.run();
				outcome.restored += inserted.changes;
				// Email feeds have nothing to poll; the caller only reschedules polls for these ids.
				if (snapshot.kind === 'rss') outcome.feedIds.push(snapshot.id);
				if (row.blockedSenderKey) {
					tx.delete(inboundBlock)
						.where(
							and(eq(inboundBlock.userId, userId), eq(inboundBlock.senderKey, row.blockedSenderKey))
						)
						.run();
				}

				if (row.keptItemIds.length > 0) {
					const reattached = tx
						.update(item)
						.set({ feedId: snapshot.id, updatedAt: at })
						.where(and(eq(item.userId, userId), inArray(item.id, row.keptItemIds)))
						.run();
					outcome.restored += reattached.changes;
				}
				continue;
			}

			if (row.kind === 'deleted-item') {
				const snapshot = row.item;
				const content = row.content ?? null;
				const inserted = tx
					.insert(item)
					.values({
						id: snapshot.id,
						userId,
						url: snapshot.url,
						normalizedUrl: snapshot.normalizedUrl,
						feedId: snapshot.feedId,
						guid: snapshot.guid,
						title: snapshot.title,
						author: snapshot.author,
						siteName: snapshot.siteName,
						sourceName: snapshot.sourceName,
						sourceFaviconPng:
							snapshot.sourceFaviconPng === null
								? null
								: Buffer.from(snapshot.sourceFaviconPng, 'base64'),
						excerpt: snapshot.excerpt,
						leadImageUrl: snapshot.leadImageUrl,
						wordCount: snapshot.wordCount,
						publishedAt: dateOrNull(snapshot.publishedAt),
						savedAt: dateOrNull(snapshot.savedAt),
						enteredInboxAt: new Date(snapshot.enteredInboxAt),
						state: snapshot.state,
						snoozeUntil: dateOrNull(snapshot.snoozeUntil),
						doneReason: snapshot.doneReason,
						doneAt: dateOrNull(snapshot.doneAt),
						pinned: snapshot.pinned,
						readAt: dateOrNull(snapshot.readAt),
						progress: snapshot.progress,
						// A restored summary is readable immediately; only a missing body needs fetching.
						extractStatus: content ? 'ok' : 'pending',
						extractError: content ? snapshot.extractError : null,
						createdAt: new Date(snapshot.createdAt),
						updatedAt: at
					})
					.onConflictDoNothing()
					.run();
				if (inserted.changes > 0) {
					outcome.restored += 1;
					if (content) {
						tx.insert(itemContent)
							.values({
								itemId: snapshot.id,
								html: content.html,
								text: content.text,
								extractor: content.extractor,
								extractedAt: new Date(content.extractedAt)
							})
							.onConflictDoNothing()
							.run();
					} else if (hasOriginal(snapshot.url)) {
						// Mail has no page to fetch; an item without content stays as it was.
						outcome.reextract.push(snapshot.id);
					}
				}
				continue;
			}

			if (row.kind === 'item') {
				const changed = tx
					.update(item)
					.set({
						state: row.state,
						snoozeUntil: row.snoozeUntil === null ? null : new Date(row.snoozeUntil),
						doneReason: row.doneReason,
						doneAt: row.doneAt === null ? null : new Date(row.doneAt),
						enteredInboxAt: new Date(row.enteredInboxAt),
						pinned: row.pinned,
						// Snapshots taken before done started marking items read have no readAt key.
						...('readAt' in row ? { readAt: dateOrNull(row.readAt ?? null) } : {}),
						updatedAt: at
					})
					.where(and(eq(item.id, row.id), eq(item.userId, userId)))
					.run();
				outcome.restored += changed.changes;
			}
		}

		tx.delete(undo).where(eq(undo.userId, userId)).run();
		return outcome;
	});
}
