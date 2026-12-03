import {
	blob,
	index,
	integer,
	real,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
import { user } from './auth.schema';

export * from './auth.schema';

export type Theme = 'system' | 'light' | 'dark';

export type Typography = {
	font: 'serif' | 'sans';
	size: number;
	width: 'narrow' | 'normal' | 'wide';
	lineHeight: 'tight' | 'normal' | 'loose';
};

export const defaultTypography: Typography = {
	font: 'serif',
	size: 21,
	width: 'normal',
	lineHeight: 'normal'
};

export const settings = sqliteTable(
	'settings',
	{
		userId: text('user_id')
			.primaryKey()
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		theme: text('theme', { enum: ['system', 'light', 'dark'] })
			.notNull()
			.default('system'),
		sidebarOpen: integer('sidebar_open', { mode: 'boolean' }).notNull().default(true),
		infoOpen: integer('info_open', { mode: 'boolean' }).notNull().default(true),
		timezone: text('timezone').notNull().default(''),
		typography: text('typography', { mode: 'json' }).$type<Typography>().notNull(),
		/** Local part of the private inbound email address; null until the owner generates one. */
		inboundToken: text('inbound_token')
	},
	(table) => [uniqueIndex('settings_inbound_token_idx').on(table.inboundToken)]
);

export type Settings = typeof settings.$inferSelect;

export type ItemState = 'inbox' | 'snoozed' | 'done';
export type ExtractStatus = 'pending' | 'ok' | 'failed';
export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

export type FeedKind = 'rss' | 'email';

/**
 * One subscription. For `rss` feeds `url` is the feed itself and `siteUrl` the page it belongs
 * to. For `email` feeds (one per newsletter sender) `url` is `email:<sender key>`; they are never
 * polled.
 */
export const feed = sqliteTable(
	'feed',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['rss', 'email'] })
			.notNull()
			.default('rss'),
		url: text('url').notNull(),
		siteUrl: text('site_url'),
		title: text('title').notNull().default(''),
		customTitle: text('custom_title'),
		/** 32px PNG, fetched once when subscribing. Null falls back to an initial badge. */
		faviconPng: blob('favicon_png', { mode: 'buffer' }),
		/** Days of untouched inbox life; null turns auto-done off for this feed. */
		autoDoneDays: integer('auto_done_days').default(30),
		etag: text('etag'),
		lastModified: text('last_modified'),
		lastPolledAt: integer('last_polled_at', { mode: 'timestamp_ms' }),
		nextPollAt: integer('next_poll_at', { mode: 'timestamp_ms' }),
		errorCount: integer('error_count').notNull().default(0),
		lastError: text('last_error'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [
		uniqueIndex('feed_user_url_idx').on(table.userId, table.url),
		index('feed_due_idx').on(table.nextPollAt)
	]
);

export const item = sqliteTable(
	'item',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** The URL the owner entered, kept for "Open original". */
		url: text('url').notNull(),
		/** Normalized form used for duplicate detection. */
		normalizedUrl: text('normalized_url').notNull(),
		/** Plain column, not a foreign key: kept items outlive their feed. */
		feedId: text('feed_id'),
		guid: text('guid'),
		title: text('title').notNull().default(''),
		author: text('author'),
		siteName: text('site_name'),
		/** Denormalized feed title, so items keep their source after unsubscribe. */
		sourceName: text('source_name'),
		/** Denormalized 32px feed favicon, so kept items still render their source. */
		sourceFaviconPng: blob('source_favicon_png', { mode: 'buffer' }),
		excerpt: text('excerpt'),
		leadImageUrl: text('lead_image_url'),
		wordCount: integer('word_count'),
		publishedAt: integer('published_at', { mode: 'timestamp_ms' }),
		savedAt: integer('saved_at', { mode: 'timestamp_ms' }),
		enteredInboxAt: integer('entered_inbox_at', { mode: 'timestamp_ms' }).notNull(),
		state: text('state', { enum: ['inbox', 'snoozed', 'done'] })
			.notNull()
			.default('inbox'),
		snoozeUntil: integer('snooze_until', { mode: 'timestamp_ms' }),
		doneReason: text('done_reason'),
		/** When the item last entered the done state; the Done view sorts on it. */
		doneAt: integer('done_at', { mode: 'timestamp_ms' }),
		pinned: integer('pinned', { mode: 'boolean' }).notNull().default(false),
		readAt: integer('read_at', { mode: 'timestamp_ms' }),
		progress: real('progress').notNull().default(0),
		extractStatus: text('extract_status', { enum: ['pending', 'ok', 'failed'] })
			.notNull()
			.default('pending'),
		extractError: text('extract_error'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [
		uniqueIndex('item_user_normalized_idx').on(table.userId, table.normalizedUrl),
		uniqueIndex('item_feed_guid_idx').on(table.feedId, table.guid),
		index('item_feed_idx').on(table.feedId, table.enteredInboxAt),
		index('item_inbox_idx').on(table.userId, table.state, table.enteredInboxAt),
		index('item_done_idx').on(table.userId, table.state, table.doneAt),
		index('item_snooze_idx').on(table.state, table.snoozeUntil)
	]
);

/**
 * Feed entries matched to an item that already exists and was left untouched. Polls skip these so
 * a canonical URL that differs from the entry link cannot re-insert the same entry every time.
 */
export const feedSeen = sqliteTable(
	'feed_seen',
	{
		feedId: text('feed_id')
			.notNull()
			.references(() => feed.id, { onDelete: 'cascade' }),
		/** The entry's GUID when it has one; null for feeds that only publish links. */
		guid: text('guid'),
		/** The normalized entry link, always present. */
		normalizedUrl: text('normalized_url').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [
		uniqueIndex('feed_seen_feed_guid_idx').on(table.feedId, table.guid),
		uniqueIndex('feed_seen_feed_url_idx').on(table.feedId, table.normalizedUrl)
	]
);

/** One row per user: the snapshot needed to undo their most recent triage action. */
export const undo = sqliteTable('undo', {
	userId: text('user_id')
		.primaryKey()
		.notNull()
		.references(() => user.id, { onDelete: 'cascade' }),
	token: text('token').notNull(),
	rows: text('rows', { mode: 'json' }).$type<UndoRow[]>().notNull(),
	createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
	expiresAt: integer('expires_at', { mode: 'timestamp_ms' }).notNull()
});

/** The item fields triage changes; times are epoch milliseconds so JSON round-trips cleanly. */
export type UndoTriageRow = {
	kind: 'item';
	id: string;
	state: ItemState;
	snoozeUntil: number | null;
	doneReason: string | null;
	doneAt: number | null;
	enteredInboxAt: number;
	pinned: boolean;
	/** Absent on snapshots recorded before done started marking items read; those leave it alone. */
	readAt?: number | null;
};

/** A feed row plus the kept items that must point at it again after an unsubscribe undo. */
export type UndoFeedRow = {
	kind: 'feed';
	feed: {
		id: string;
		userId: string;
		kind: FeedKind;
		url: string;
		siteUrl: string | null;
		title: string;
		customTitle: string | null;
		faviconPng: string | null;
		autoDoneDays: number | null;
		etag: string | null;
		lastModified: string | null;
		lastPolledAt: number | null;
		nextPollAt: number | null;
		errorCount: number;
		lastError: string | null;
		createdAt: number;
		updatedAt: number;
	};
	keptItemIds: string[];
	/** Email feeds only: the sender block added by the unsubscribe, removed again by undo. */
	blockedSenderKey: string | null;
};

/** A fully serialized item (and its content) so unsubscribe can restore the rows it deleted. */
export type UndoDeletedItemRow = {
	kind: 'deleted-item';
	item: {
		id: string;
		userId: string;
		url: string;
		normalizedUrl: string;
		feedId: string | null;
		guid: string | null;
		title: string;
		author: string | null;
		siteName: string | null;
		sourceName: string | null;
		sourceFaviconPng: string | null;
		excerpt: string | null;
		leadImageUrl: string | null;
		wordCount: number | null;
		publishedAt: number | null;
		savedAt: number | null;
		enteredInboxAt: number;
		state: ItemState;
		snoozeUntil: number | null;
		doneReason: string | null;
		doneAt: number | null;
		pinned: boolean;
		readAt: number | null;
		progress: number;
		extractStatus: ExtractStatus;
		extractError: string | null;
		createdAt: number;
		updatedAt: number;
	};
	/** The stored article or feed summary, restored with the item instead of re-extracting. */
	content: {
		html: string;
		text: string;
		extractor: string;
		extractedAt: number;
	} | null;
};

export type UndoRow = UndoTriageRow | UndoFeedRow | UndoDeletedItemRow;

export const itemContent = sqliteTable('item_content', {
	itemId: text('item_id')
		.primaryKey()
		.notNull()
		.references(() => item.id, { onDelete: 'cascade' }),
	html: text('html').notNull(),
	text: text('text').notNull(),
	extractor: text('extractor').notNull(),
	extractedAt: integer('extracted_at', { mode: 'timestamp_ms' }).notNull()
});

export const job = sqliteTable(
	'job',
	{
		id: text('id').primaryKey(),
		kind: text('kind').notNull(),
		payload: text('payload', { mode: 'json' }).$type<Record<string, unknown>>().notNull(),
		status: text('status', { enum: ['queued', 'running', 'done', 'failed'] })
			.notNull()
			.default('queued'),
		attempts: integer('attempts').notNull().default(0),
		runAt: integer('run_at', { mode: 'timestamp_ms' }).notNull(),
		lastError: text('last_error'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [index('job_due_idx').on(table.status, table.runAt)]
);

export type InboundStatus = 'queued' | 'ingested' | 'blocked' | 'failed';

/** Raw inbound mail, kept until ingested and for 30 days after so it can be re-rendered. */
export const inboundMessage = sqliteTable(
	'inbound_message',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** Message-ID header without angle brackets; a content hash when the header is missing. */
		messageId: text('message_id').notNull(),
		envelopeFrom: text('envelope_from'),
		envelopeTo: text('envelope_to').notNull(),
		/** Raw RFC 822 bytes; nulled once older than the retention window. */
		raw: blob('raw', { mode: 'buffer' }),
		status: text('status', { enum: ['queued', 'ingested', 'blocked', 'failed'] }).notNull(),
		/** Subject and sender, kept after `raw` is dropped so Settings can still list failures. */
		subject: text('subject'),
		sender: text('sender'),
		/** Set when the message was dropped by a block, so unblocking can queue it again. */
		senderKey: text('sender_key'),
		itemId: text('item_id'),
		error: text('error'),
		receivedAt: integer('received_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [
		uniqueIndex('inbound_user_message_idx').on(table.userId, table.messageId),
		index('inbound_received_idx').on(table.userId, table.receivedAt)
	]
);

/** Senders the owner unsubscribed from; mail from them is dropped on arrival. */
export const inboundBlock = sqliteTable(
	'inbound_block',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		senderKey: text('sender_key').notNull(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(table) => [uniqueIndex('inbound_block_idx').on(table.userId, table.senderKey)]
);

export type Feed = typeof feed.$inferSelect;
export type NewFeed = typeof feed.$inferInsert;
export type Item = typeof item.$inferSelect;
export type NewItem = typeof item.$inferInsert;
export type ItemContent = typeof itemContent.$inferSelect;
export type Job = typeof job.$inferSelect;
