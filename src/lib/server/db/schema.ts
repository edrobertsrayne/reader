import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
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

export const settings = sqliteTable('settings', {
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
	typography: text('typography', { mode: 'json' }).$type<Typography>().notNull()
});

export type Settings = typeof settings.$inferSelect;

export type ItemState = 'inbox' | 'snoozed' | 'done';
export type ExtractStatus = 'pending' | 'ok' | 'failed';
export type JobStatus = 'queued' | 'running' | 'done' | 'failed';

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
		/** Feeds arrive in step 4; kept as a plain column so the item model never reshapes. */
		feedId: text('feed_id'),
		guid: text('guid'),
		title: text('title').notNull().default(''),
		author: text('author'),
		siteName: text('site_name'),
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
		index('item_inbox_idx').on(table.userId, table.state, table.enteredInboxAt),
		index('item_done_idx').on(table.userId, table.state, table.doneAt),
		index('item_snooze_idx').on(table.state, table.snoozeUntil)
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
export type UndoRow = {
	id: string;
	state: ItemState;
	snoozeUntil: number | null;
	doneReason: string | null;
	doneAt: number | null;
	enteredInboxAt: number;
	pinned: boolean;
};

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

export type Item = typeof item.$inferSelect;
export type NewItem = typeof item.$inferInsert;
export type ItemContent = typeof itemContent.$inferSelect;
export type Job = typeof job.$inferSelect;
