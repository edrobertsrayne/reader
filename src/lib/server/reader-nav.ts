import { and, desc, eq } from 'drizzle-orm';
import { db } from './db/index.ts';
import { item } from './db/schema.ts';

/** Where the reader's article sits in the inbox, and the items on either side of it. */
export type ReaderPosition = {
	/** 1-based rank in the inbox, so it can be shown as `index / total`. */
	index: number;
	total: number;
	/** The item above it in the inbox list. */
	prevId: string | null;
	/** The item below it in the inbox list. */
	nextId: string | null;
};

/**
 * The inbox position for an item, ordered exactly like `listItems(userId, 'inbox')`: newest
 * `enteredInboxAt` first, then the highest id. Items outside the inbox have no position, so the
 * reader hides its counter and neighbour buttons for them.
 */
export function readerPosition(userId: string, itemId: string): ReaderPosition | null {
	const current = db
		.select({ state: item.state })
		.from(item)
		.where(and(eq(item.id, itemId), eq(item.userId, userId)))
		.get();

	if (!current || current.state !== 'inbox') return null;

	const rows = db
		.select({ id: item.id })
		.from(item)
		.where(and(eq(item.userId, userId), eq(item.state, 'inbox')))
		.orderBy(desc(item.enteredInboxAt), desc(item.id))
		.all();

	const index = rows.findIndex((row) => row.id === itemId);
	if (index < 0) return null;

	return {
		index: index + 1,
		total: rows.length,
		prevId: rows[index - 1]?.id ?? null,
		nextId: rows[index + 1]?.id ?? null
	};
}
