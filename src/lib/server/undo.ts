import { and, eq } from 'drizzle-orm';
import { now } from './clock.ts';
import { db } from './db/index.ts';
import { item, undo, type UndoRow } from './db/schema.ts';

/** How long an undo token stays valid. One level, replaced by every new action. */
export const UNDO_WINDOW_MS = 8_000;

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

/**
 * Restores the most recent snapshot when the token is the latest and still fresh. Without a token
 * (the `z` shortcut after a reload) the latest snapshot is used. Returns how many rows changed.
 */
export function undoLast(userId: string, token?: string): number {
	return db.transaction((tx) => {
		const saved = tx.select().from(undo).where(eq(undo.userId, userId)).get();
		if (!saved) return 0;

		const expired = saved.expiresAt.getTime() <= now().getTime();
		const stale = token !== undefined && token !== saved.token;
		if (expired || stale) {
			if (expired) tx.delete(undo).where(eq(undo.userId, userId)).run();
			return 0;
		}

		const at = now();
		let restored = 0;
		for (const row of saved.rows) {
			const changed = tx
				.update(item)
				.set({
					state: row.state,
					snoozeUntil: row.snoozeUntil === null ? null : new Date(row.snoozeUntil),
					doneReason: row.doneReason,
					doneAt: row.doneAt === null ? null : new Date(row.doneAt),
					enteredInboxAt: new Date(row.enteredInboxAt),
					pinned: row.pinned,
					updatedAt: at
				})
				.where(and(eq(item.id, row.id), eq(item.userId, userId)))
				.run();
			restored += changed.changes;
		}

		tx.delete(undo).where(eq(undo.userId, userId)).run();
		return restored;
	});
}
