import { and, eq, inArray, lte, sql, type SQL } from 'drizzle-orm';
import { now } from './clock.ts';
import { db } from './db/index.ts';
import { item, type UndoRow } from './db/schema.ts';
import { recordUndo } from './undo.ts';

export type TriageResult = {
	/** Null when no row matched, so the client has nothing to undo. */
	undoToken: string | null;
	changed: number;
	pinned?: boolean;
};

export type DoneReason = 'manual' | 'auto';

function snapshot(row: typeof item.$inferSelect): UndoRow {
	return {
		kind: 'item',
		id: row.id,
		state: row.state,
		snoozeUntil: row.snoozeUntil?.getTime() ?? null,
		doneReason: row.doneReason,
		doneAt: row.doneAt?.getTime() ?? null,
		enteredInboxAt: row.enteredInboxAt.getTime(),
		pinned: row.pinned,
		readAt: row.readAt?.getTime() ?? null
	};
}

/** A column value, or a SQL expression when one patch must keep each row's own value. */
type Patch = Partial<{
	[K in keyof Omit<typeof item.$inferInsert, 'id' | 'userId'>]: (typeof item.$inferInsert)[K] | SQL;
}>;

/** System actions pass `recordUndo: false` so they cannot replace the owner's one undo level. */
export type TriageOptions = { recordUndo?: boolean };

function updateAndRecord(
	userId: string,
	ids: string[],
	patch: Patch,
	options: TriageOptions = {}
): TriageResult {
	const at = now();
	const result = db.transaction((tx) => {
		const previous = tx
			.select()
			.from(item)
			.where(and(eq(item.userId, userId), inArray(item.id, ids)))
			.all();

		if (previous.length === 0) return { previous, changed: 0 };

		const changed = tx
			.update(item)
			.set({ ...patch, updatedAt: at })
			.where(and(eq(item.userId, userId), inArray(item.id, ids)))
			.run();

		return { previous, changed: changed.changes };
	});

	if (result.changed === 0) return { undoToken: null, changed: 0 };
	if (options.recordUndo === false) return { undoToken: null, changed: result.changed };

	return {
		undoToken: recordUndo(userId, result.previous.map(snapshot)),
		changed: result.changed
	};
}

/**
 * Marks items done. Step 4 passes `auto`; auto-done is a system action with no undo entry and no
 * read mark. A manual done also counts as reading the item, so it keeps an earlier read time.
 */
export function markDone(
	userId: string,
	ids: string[],
	reason: DoneReason = 'manual',
	options: TriageOptions = {}
): TriageResult {
	const at = now();
	return updateAndRecord(
		userId,
		ids,
		{
			state: 'done',
			doneReason: reason,
			doneAt: at,
			snoozeUntil: null,
			...(reason === 'manual' ? { readAt: sql`coalesce(${item.readAt}, ${at.getTime()})` } : {})
		},
		options
	);
}

/** Moves items back to the inbox, where they look new. */
export function moveToInbox(userId: string, ids: string[]): TriageResult {
	const at = now();
	return updateAndRecord(userId, ids, {
		state: 'inbox',
		snoozeUntil: null,
		doneReason: null,
		doneAt: null,
		enteredInboxAt: at
	});
}

export function snooze(userId: string, ids: string[], until: Date): TriageResult {
	return updateAndRecord(userId, ids, {
		state: 'snoozed',
		snoozeUntil: until,
		doneReason: null,
		doneAt: null
	});
}

/** Pins everything unless every target is already pinned, which unpins. */
export function togglePin(userId: string, ids: string[]): TriageResult {
	const at = now();
	const result = db.transaction((tx) => {
		const previous = tx
			.select()
			.from(item)
			.where(and(eq(item.userId, userId), inArray(item.id, ids)))
			.all();

		if (previous.length === 0) return { previous, changed: 0, pinned: false };

		const pinned = !previous.every((row) => row.pinned);
		const changed = tx
			.update(item)
			.set({ pinned, updatedAt: at })
			.where(and(eq(item.userId, userId), inArray(item.id, ids)))
			.run();

		return { previous, changed: changed.changes, pinned };
	});

	if (result.changed === 0) return { undoToken: null, changed: 0, pinned: result.pinned };

	return {
		undoToken: recordUndo(userId, result.previous.map(snapshot)),
		changed: result.changed,
		pinned: result.pinned
	};
}

/** Wakes every snoozed item whose time has passed. A system action, so it records no undo. */
export function wakeSnoozed(): number {
	const at = now();

	const woken = db
		.update(item)
		.set({
			state: 'inbox',
			snoozeUntil: null,
			doneReason: null,
			doneAt: null,
			enteredInboxAt: at,
			updatedAt: at
		})
		.where(and(eq(item.state, 'snoozed'), lte(item.snoozeUntil, at)))
		.run();

	return woken.changes;
}
