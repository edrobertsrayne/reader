import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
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
