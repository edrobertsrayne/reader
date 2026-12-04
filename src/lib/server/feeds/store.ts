import { and, count, desc, eq, inArray, isNotNull, isNull, lt, ne, or } from 'drizzle-orm';
import { hostname } from '#lib/format.ts';
import { normalizeUrl, tryNormalizeUrl } from '#lib/url.ts';
import { now } from '../clock.ts';
import { db } from '../db/index.ts';
import {
	feed,
	feedSeen,
	inboundBlock,
	item,
	itemContent,
	type Feed,
	type Item,
	type ItemContent,
	type UndoDeletedItemRow,
	type UndoFeedRow,
	type UndoRow
} from '../db/schema.ts';
import { enqueueExtraction } from '../jobs/extract.ts';
import { FEED_SUMMARY_EXTRACTOR } from '../extract.ts';
import { ensureExpiryScheduled, schedulePoll } from '../jobs/schedule.ts';
import { INBOX_PAGE_SIZE, type InboxPage } from '../items.ts';
import { markDone, type TriageResult } from '../triage.ts';
import { recordUndo } from '../undo.ts';
import {
	FetchTimeoutError,
	FetchUnreachableError,
	UrlBlockedError,
	fetchPage,
	type FetchedPage
} from '../safe-fetch.ts';
import { FeedError } from './errors.ts';
import { fetchFavicon } from './favicon.ts';
import {
	dedupeEntries,
	latestEntries,
	mapFeed,
	parseFeedDocument,
	type MappedEntry
} from './parse.ts';
import {
	AUTO_DONE_DEFAULT_DAYS,
	POLL_INTERVAL_MS,
	pollBackoffMs,
	shouldAutoDone
} from './policy.ts';
import { prepareSummary } from './summary.ts';
import { senderKeyOfFeedUrl } from '../email/sender.ts';

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

export type SubscribeOutcome =
	{ status: 'subscribed'; feed: Feed; imported: number } | { status: 'duplicate'; feed: Feed };

export function displayTitle(feedRow: Pick<Feed, 'title' | 'customTitle'>): string {
	return feedRow.customTitle?.trim() || feedRow.title.trim() || 'Untitled feed';
}

/** Whether the user already subscribes to this feed URL, compared in normalized form. */
export function isSubscribedToFeed(userId: string, feedUrl: string): boolean {
	const url = tryNormalizeUrl(feedUrl);
	if (!url) return false;
	return (
		db
			.select({ id: feed.id })
			.from(feed)
			.where(and(eq(feed.userId, userId), eq(feed.url, url)))
			.get() !== undefined
	);
}

export function listFeeds(userId: string): Feed[] {
	return db
		.select()
		.from(feed)
		.where(eq(feed.userId, userId))
		.all()
		.sort((a, b) =>
			displayTitle(a).localeCompare(displayTitle(b), undefined, { sensitivity: 'base' })
		);
}

/** The feed fields the sidebar and the tablet rail render. */
export function listFeedLinks(userId: string) {
	return listFeeds(userId).map((row) => ({
		id: row.id,
		title: displayTitle(row),
		kind: row.kind,
		errorCount: row.errorCount,
		lastError: row.lastError,
		faviconUrl: row.faviconPng ? `/api/feeds/${row.id}/favicon` : null
	}));
}

/** How many inbox items each feed has, in one grouped query for the sidebar counts. */
export function countFeedInboxItems(userId: string): Record<string, number> {
	const rows = db
		.select({ feedId: item.feedId, total: count() })
		.from(item)
		.where(and(eq(item.userId, userId), eq(item.state, 'inbox'), isNotNull(item.feedId)))
		.groupBy(item.feedId)
		.all();

	const counts: Record<string, number> = {};
	for (const row of rows) {
		if (row.feedId) counts[row.feedId] = row.total;
	}
	return counts;
}

export function getFeed(userId: string, id: string): Feed | null {
	return (
		db
			.select()
			.from(feed)
			.where(and(eq(feed.id, id), eq(feed.userId, userId)))
			.get() ?? null
	);
}

export function getFeedById(id: string): Feed | null {
	return db.select().from(feed).where(eq(feed.id, id)).get() ?? null;
}

export function listFeedItems(userId: string, feedId: string, cursor?: string | null): InboxPage {
	const after = decodeFeedCursor(cursor ?? null);
	const filters = [eq(item.userId, userId), eq(item.feedId, feedId)];
	if (after) {
		filters.push(
			or(
				lt(item.enteredInboxAt, after.at),
				and(eq(item.enteredInboxAt, after.at), lt(item.id, after.id))
			)!
		);
	}

	const rows = db
		.select()
		.from(item)
		.where(and(...filters))
		.orderBy(desc(item.enteredInboxAt), desc(item.id))
		.limit(INBOX_PAGE_SIZE + 1)
		.all();

	const hasMore = rows.length > INBOX_PAGE_SIZE;
	const items = hasMore ? rows.slice(0, INBOX_PAGE_SIZE) : rows;
	const last = items.at(-1);

	return {
		items,
		nextCursor: hasMore && last ? `${last.enteredInboxAt.getTime()}_${last.id}` : null
	};
}

function decodeFeedCursor(cursor: string | null): { at: Date; id: string } | null {
	if (!cursor) return null;
	const separator = cursor.indexOf('_');
	if (separator === -1) return null;

	const at = Number(cursor.slice(0, separator));
	const id = cursor.slice(separator + 1);
	if (!Number.isFinite(at) || !id) return null;

	return { at: new Date(at), id };
}

function insertEntries(
	tx: Tx,
	userId: string,
	feedRow: Feed,
	entries: MappedEntry[],
	at: Date
): string[] {
	const sourceName = displayTitle(feedRow);
	const seenGuids = new Set<string>();
	const seenUrls = new Set<string>();
	const inserted: string[] = [];

	for (const [index, entry] of entries.entries()) {
		let normalizedUrl: string;
		try {
			normalizedUrl = normalizeUrl(entry.url);
		} catch {
			continue;
		}
		if (seenUrls.has(normalizedUrl)) continue;
		if (entry.guid && seenGuids.has(entry.guid)) continue;
		seenUrls.add(normalizedUrl);
		if (entry.guid) seenGuids.add(entry.guid);

		const existing = tx
			.select({ id: item.id })
			.from(item)
			.where(and(eq(item.userId, userId), eq(item.normalizedUrl, normalizedUrl)))
			.get();
		if (existing) continue;

		if (entry.guid) {
			const sameGuid = tx
				.select({ id: item.id })
				.from(item)
				.where(and(eq(item.feedId, feedRow.id), eq(item.guid, entry.guid)))
				.get();
			if (sameGuid) continue;

			const seenGuid = tx
				.select({ guid: feedSeen.guid })
				.from(feedSeen)
				.where(and(eq(feedSeen.feedId, feedRow.id), eq(feedSeen.guid, entry.guid)))
				.get();
			if (seenGuid) continue;
		}

		const seenUrl = tx
			.select({ guid: feedSeen.guid })
			.from(feedSeen)
			.where(and(eq(feedSeen.feedId, feedRow.id), eq(feedSeen.normalizedUrl, normalizedUrl)))
			.get();
		if (seenUrl) continue;

		const summary = prepareSummary(entry.summaryHtml, entry.url);
		const id = crypto.randomUUID();
		const title = entry.title || hostname(entry.url);

		tx.insert(item)
			.values({
				id,
				userId,
				url: entry.url,
				normalizedUrl,
				feedId: feedRow.id,
				guid: entry.guid,
				title,
				author: entry.author,
				siteName: sourceName,
				sourceName,
				sourceFaviconPng: feedRow.faviconPng,
				excerpt: summary.excerpt || null,
				wordCount: summary.wordCount || null,
				publishedAt: entry.publishedAt,
				enteredInboxAt: new Date(at.getTime() - index),
				state: 'inbox',
				progress: 0,
				extractStatus: 'pending',
				createdAt: at,
				updatedAt: at
			})
			.run();

		if (summary.html) {
			tx.insert(itemContent)
				.values({
					itemId: id,
					html: summary.html,
					text: summary.text,
					extractor: FEED_SUMMARY_EXTRACTOR,
					extractedAt: at
				})
				.run();
		}

		inserted.push(id);
	}

	return inserted;
}

function uniqueViolation(error: unknown): boolean {
	if (!(error instanceof Error)) return false;
	const code = (error as Error & { code?: string }).code ?? '';
	return code.startsWith('SQLITE_CONSTRAINT') || /UNIQUE constraint failed/i.test(error.message);
}

/**
 * Subscribes to one feed URL: fetch, parse, store the feed and its latest ten entries, fetch the
 * favicon once and schedule the first poll. The caller has already resolved discovery choices.
 */
export async function subscribeToFeed(
	userId: string,
	input: string,
	siteUrlHint: string | null = null
): Promise<SubscribeOutcome> {
	let url: string;
	try {
		url = normalizeUrl(input);
	} catch {
		throw new FeedError('Enter a valid feed or site URL.');
	}

	const already = db
		.select()
		.from(feed)
		.where(and(eq(feed.userId, userId), eq(feed.url, url)))
		.get();
	if (already) return { status: 'duplicate', feed: already };

	let page: FetchedPage;
	try {
		page = await fetchPage(url);
	} catch (error) {
		if (error instanceof UrlBlockedError) {
			throw new FeedError("That feed's address can't be fetched. Private addresses are blocked.");
		}
		if (error instanceof FetchTimeoutError)
			throw new FeedError('That feed took too long to respond.');
		if (error instanceof FetchUnreachableError) throw new FeedError("Couldn't reach that feed.");
		throw error;
	}

	if (page.status >= 300) throw new FeedError(`That feed returned HTTP ${page.status}.`);

	const finalUrl = normalizeUrl(page.finalUrl.href);
	const parsed = parseFeedDocument(page.body);
	if (!parsed) throw new FeedError('That URL is not a feed.');

	const mapped = mapFeed(parsed, finalUrl);
	const favicon = await fetchFavicon(mapped.siteUrl ?? siteUrlHint, finalUrl, mapped.iconUrl);
	const at = now();
	const nextPollAt = new Date(at.getTime() + POLL_INTERVAL_MS);
	const title = mapped.title || hostname(finalUrl);

	try {
		const result = db.transaction((tx) => {
			const existing = tx
				.select()
				.from(feed)
				.where(and(eq(feed.userId, userId), eq(feed.url, finalUrl)))
				.get();
			if (existing) return { duplicate: existing, inserted: [] as string[], row: null };

			const row = tx
				.insert(feed)
				.values({
					id: crypto.randomUUID(),
					userId,
					url: finalUrl,
					siteUrl: mapped.siteUrl ?? siteUrlHint,
					title,
					faviconPng: favicon,
					autoDoneDays: AUTO_DONE_DEFAULT_DAYS,
					etag: page.etag,
					lastModified: page.lastModified,
					lastPolledAt: at,
					nextPollAt,
					errorCount: 0,
					createdAt: at,
					updatedAt: at
				})
				.returning()
				.get();

			const inserted = insertEntries(
				tx,
				userId,
				row,
				latestEntries(dedupeEntries(mapped.entries)),
				at
			);
			return { duplicate: null, inserted, row };
		});

		if (result.duplicate) return { status: 'duplicate', feed: result.duplicate };
		if (!result.row) throw new Error('Feed insert did not return a row');

		for (const id of result.inserted) enqueueExtraction(id);
		schedulePoll(result.row.id, nextPollAt);
		ensureExpiryScheduled();

		return { status: 'subscribed', feed: result.row, imported: result.inserted.length };
	} catch (error) {
		if (uniqueViolation(error)) {
			const existing = db
				.select()
				.from(feed)
				.where(and(eq(feed.userId, userId), eq(feed.url, finalUrl)))
				.get();
			if (existing) return { status: 'duplicate', feed: existing };
		}
		throw error;
	}
}

function pollFailureMessage(error: unknown): string {
	if (error instanceof UrlBlockedError) return "The feed's address is not allowed.";
	if (error instanceof FetchTimeoutError) return 'The feed took too long to respond.';
	if (error instanceof FetchUnreachableError) return 'Could not reach the feed.';
	if (error instanceof Error && error.message.startsWith('HTTP ')) {
		return `The feed returned ${error.message}.`;
	}
	if (error instanceof Error && error.message) return error.message;
	return 'Could not poll the feed.';
}

function recordPollFailure(feedId: string, error: unknown, at: Date): void {
	const current = getFeedById(feedId);
	if (!current) return;

	const errorCount = current.errorCount + 1;
	db.update(feed)
		.set({
			errorCount,
			lastError: pollFailureMessage(error),
			lastPolledAt: at,
			nextPollAt: new Date(at.getTime() + pollBackoffMs(errorCount)),
			updatedAt: at
		})
		.where(eq(feed.id, feedId))
		.run();
}

/**
 * One poll attempt. A failed fetch or parse records the error, backs off and returns normally; the
 * job runner's retry policy is only for unexpected crashes. A 304 clears errors and reschedules.
 */
export async function pollFeedOnce(
	feedId: string
): Promise<{ nextPollAt: Date; newItems: number }> {
	const current = getFeedById(feedId);
	if (!current) return { nextPollAt: now(), newItems: 0 };
	// Email feeds are filled by inbound mail and have no URL to poll.
	if (current.kind === 'email') return { nextPollAt: now(), newItems: 0 };

	const at = now();
	if (current.nextPollAt && current.nextPollAt.getTime() > at.getTime()) {
		return { nextPollAt: current.nextPollAt, newItems: 0 };
	}

	const nextPollAt = new Date(at.getTime() + POLL_INTERVAL_MS);

	try {
		const page = await fetchPage(current.url, {
			etag: current.etag,
			lastModified: current.lastModified
		});

		if (page.status === 304) {
			db.update(feed)
				.set({
					etag: page.etag ?? current.etag,
					lastModified: page.lastModified ?? current.lastModified,
					lastPolledAt: at,
					nextPollAt,
					errorCount: 0,
					lastError: null,
					updatedAt: at
				})
				.where(eq(feed.id, feedId))
				.run();

			return { nextPollAt, newItems: 0 };
		}

		if (page.status < 200 || page.status >= 300) {
			throw new Error(`HTTP ${page.status}`);
		}

		const parsed = parseFeedDocument(page.body);
		if (!parsed) throw new Error('The feed could not be parsed.');
		const mapped = mapFeed(parsed, page.finalUrl.href);

		const inserted = db.transaction((tx) => {
			const row = tx.select().from(feed).where(eq(feed.id, feedId)).get();
			if (!row) return [] as string[];

			const title = row.customTitle ? row.title : mapped.title || row.title;
			tx.update(feed)
				.set({
					title,
					siteUrl: mapped.siteUrl ?? row.siteUrl,
					etag: page.etag ?? row.etag,
					lastModified: page.lastModified ?? row.lastModified,
					lastPolledAt: at,
					nextPollAt,
					errorCount: 0,
					lastError: null,
					updatedAt: at
				})
				.where(eq(feed.id, feedId))
				.run();

			return insertEntries(
				tx,
				row.userId,
				{ ...row, title },
				latestEntries(dedupeEntries(mapped.entries)),
				at
			);
		});

		for (const id of inserted) enqueueExtraction(id);
		return { nextPollAt, newItems: inserted.length };
	} catch (error) {
		recordPollFailure(feedId, error, at);
		const failed = getFeedById(feedId);
		return { nextPollAt: failed?.nextPollAt ?? at, newItems: 0 };
	}
}

export function setFeedTitle(userId: string, feedId: string, title: string): Feed | null {
	const current = getFeed(userId, feedId);
	if (!current) return null;

	const at = now();
	const customTitle = title.trim() || null;
	const updated = db
		.update(feed)
		.set({ customTitle, updatedAt: at })
		.where(and(eq(feed.id, feedId), eq(feed.userId, userId)))
		.returning()
		.get();
	if (!updated) return null;

	db.update(item)
		.set({ sourceName: displayTitle(updated), updatedAt: at })
		.where(and(eq(item.userId, userId), eq(item.feedId, feedId)))
		.run();

	return updated;
}

export function setFeedAutoDoneDays(
	userId: string,
	feedId: string,
	days: number | null
): Feed | null {
	return (
		db
			.update(feed)
			.set({ autoDoneDays: days, updatedAt: now() })
			.where(and(eq(feed.id, feedId), eq(feed.userId, userId)))
			.returning()
			.get() ?? null
	);
}

export function markAllFeedDone(userId: string, feedId: string): TriageResult | null {
	if (!getFeed(userId, feedId)) return null;

	const ids = db
		.select({ id: item.id })
		.from(item)
		.where(and(eq(item.userId, userId), eq(item.feedId, feedId), ne(item.state, 'done')))
		.all()
		.map((row) => row.id);
	if (ids.length === 0) return { undoToken: null, changed: 0 };

	return markDone(userId, ids, 'manual');
}

function serializeFeedSnapshot(row: Feed): UndoFeedRow {
	return {
		kind: 'feed',
		feed: {
			id: row.id,
			userId: row.userId,
			kind: row.kind,
			url: row.url,
			siteUrl: row.siteUrl,
			title: row.title,
			customTitle: row.customTitle,
			faviconPng: row.faviconPng?.toString('base64') ?? null,
			autoDoneDays: row.autoDoneDays,
			etag: row.etag,
			lastModified: row.lastModified,
			lastPolledAt: row.lastPolledAt?.getTime() ?? null,
			nextPollAt: row.nextPollAt?.getTime() ?? null,
			errorCount: row.errorCount,
			lastError: row.lastError,
			createdAt: row.createdAt.getTime(),
			updatedAt: row.updatedAt.getTime()
		},
		keptItemIds: [],
		blockedSenderKey: null
	};
}

function serializeDeletedItem(row: Item, content: ItemContent | null): UndoDeletedItemRow {
	return {
		kind: 'deleted-item',
		item: {
			id: row.id,
			userId: row.userId,
			url: row.url,
			normalizedUrl: row.normalizedUrl,
			feedId: row.feedId,
			guid: row.guid,
			title: row.title,
			author: row.author,
			siteName: row.siteName,
			sourceName: row.sourceName,
			sourceFaviconPng: row.sourceFaviconPng?.toString('base64') ?? null,
			excerpt: row.excerpt,
			leadImageUrl: row.leadImageUrl,
			wordCount: row.wordCount,
			publishedAt: row.publishedAt?.getTime() ?? null,
			savedAt: row.savedAt?.getTime() ?? null,
			enteredInboxAt: row.enteredInboxAt.getTime(),
			state: row.state,
			snoozeUntil: row.snoozeUntil?.getTime() ?? null,
			doneReason: row.doneReason,
			doneAt: row.doneAt?.getTime() ?? null,
			pinned: row.pinned,
			readAt: row.readAt?.getTime() ?? null,
			progress: row.progress,
			extractStatus: row.extractStatus,
			extractError: row.extractError,
			createdAt: row.createdAt.getTime(),
			updatedAt: row.updatedAt.getTime()
		},
		content: content
			? {
					html: content.html,
					text: content.text,
					extractor: content.extractor,
					extractedAt: content.extractedAt.getTime()
				}
			: null
	};
}

/**
 * Unsubscribes: untouched inbox items are deleted, every item the owner engaged with is kept but
 * detached, and one undo snapshot holds the feed and deleted rows.
 */
export function unsubscribeFeed(
	userId: string,
	feedId: string
): { undoToken: string; removed: number; kept: number; title: string } | null {
	const current = getFeed(userId, feedId);
	if (!current) return null;

	const at = now();
	const result = db.transaction((tx) => {
		const untouched = tx
			.select()
			.from(item)
			.where(
				and(
					eq(item.userId, userId),
					eq(item.feedId, feedId),
					eq(item.state, 'inbox'),
					eq(item.pinned, false),
					isNull(item.readAt),
					isNull(item.savedAt),
					eq(item.progress, 0)
				)
			)
			.all();

		const deletedIds = new Set(untouched.map((row) => row.id));
		const contents = new Map(
			(untouched.length > 0
				? tx
						.select()
						.from(itemContent)
						.where(
							inArray(
								itemContent.itemId,
								untouched.map((row) => row.id)
							)
						)
						.all()
				: []
			).map((row) => [row.itemId, row])
		);
		const kept = tx
			.select({ id: item.id })
			.from(item)
			.where(and(eq(item.userId, userId), eq(item.feedId, feedId)))
			.all()
			.filter((row) => !deletedIds.has(row.id));

		if (untouched.length > 0) {
			tx.delete(item)
				.where(
					and(
						eq(item.userId, userId),
						inArray(
							item.id,
							untouched.map((row) => row.id)
						)
					)
				)
				.run();
		}

		tx.update(item)
			.set({
				feedId: null,
				sourceName: displayTitle(current),
				sourceFaviconPng: current.faviconPng,
				updatedAt: at
			})
			.where(and(eq(item.userId, userId), eq(item.feedId, feedId)))
			.run();

		tx.delete(feed)
			.where(and(eq(feed.id, feedId), eq(feed.userId, userId)))
			.run();

		// Unsubscribing from a newsletter must also stop its mail; undo removes the block again.
		let blockedSenderKey: string | null = null;
		if (current.kind === 'email') {
			const senderKey = senderKeyOfFeedUrl(current.url);
			const inserted = tx
				.insert(inboundBlock)
				.values({ userId, senderKey, createdAt: at })
				.onConflictDoNothing()
				.run();
			if (inserted.changes > 0) blockedSenderKey = senderKey;
		}

		return { untouched, contents, kept: kept.map((row) => row.id), blockedSenderKey };
	});

	const feedSnapshot = serializeFeedSnapshot(current);
	feedSnapshot.keptItemIds = result.kept;
	feedSnapshot.blockedSenderKey = result.blockedSenderKey;
	const rows: UndoRow[] = [
		feedSnapshot,
		...result.untouched.map((row) => serializeDeletedItem(row, result.contents.get(row.id) ?? null))
	];
	const undoToken = recordUndo(userId, rows);

	return {
		undoToken,
		removed: result.untouched.length,
		kept: result.kept.length,
		title: displayTitle(current)
	};
}

/** Runs the daily auto-done rule across every feed; a system action, so it records no undo. */
export function expireFeedItems(): number {
	const at = now();
	const rows = db
		.select({ item, feed })
		.from(item)
		.innerJoin(feed, eq(item.feedId, feed.id))
		.where(eq(item.state, 'inbox'))
		.all();

	const byUser = new Map<string, string[]>();
	for (const { item: row, feed: feedRow } of rows) {
		if (!shouldAutoDone(row, feedRow, at)) continue;
		const ids = byUser.get(row.userId) ?? [];
		ids.push(row.id);
		byUser.set(row.userId, ids);
	}

	let changed = 0;
	for (const [userId, ids] of byUser) {
		changed += markDone(userId, ids, 'auto', { recordUndo: false }).changed;
	}
	return changed;
}

/** Queues a poll for every feed that has no job waiting, used once at server boot. */
export function ensureFeedJobs(): void {
	for (const row of db.select().from(feed).where(eq(feed.kind, 'rss')).all()) {
		const at = now();
		const runAt = row.nextPollAt && row.nextPollAt.getTime() > at.getTime() ? row.nextPollAt : at;
		schedulePoll(row.id, runAt);
	}
	ensureExpiryScheduled();
}

export function getFeedFavicon(userId: string, feedId: string): Buffer | null {
	const row = db
		.select({ faviconPng: feed.faviconPng })
		.from(feed)
		.where(and(eq(feed.id, feedId), eq(feed.userId, userId)))
		.get();
	return row?.faviconPng ?? null;
}

export function getItemFavicon(userId: string, itemId: string): Buffer | null {
	const row = db
		.select({ sourceFaviconPng: item.sourceFaviconPng })
		.from(item)
		.where(and(eq(item.id, itemId), eq(item.userId, userId)))
		.get();
	return row?.sourceFaviconPng ?? null;
}
