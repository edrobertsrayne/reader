import { and, count, desc, eq, gt, lt, or, sql } from 'drizzle-orm';
import { db } from './db/index.ts';
import { item } from './db/schema.ts';
import { filterCondition, type ListFilter } from './items.ts';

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
 * The inbox position for an item, ordered like the inbox list: pinned first, then newest
 * `enteredInboxAt`, then the highest id, narrowed by the active filter. Items outside that list
 * have no position, so the reader hides its counter and neighbour buttons for them.
 *
 * The rank, total and both neighbours are answered by the database; the inbox is never loaded
 * into memory just to locate one row.
 */
export function readerPosition(
	userId: string,
	itemId: string,
	filter: ListFilter = 'all'
): ReaderPosition | null {
	const narrow = filterCondition(filter);
	const scope = [eq(item.userId, userId), eq(item.state, 'inbox')];
	if (narrow) scope.push(narrow);

	const current = db
		.select({ id: item.id, pinned: item.pinned, enteredInboxAt: item.enteredInboxAt })
		.from(item)
		.where(and(eq(item.id, itemId), ...scope))
		.get();

	if (!current) return null;

	// The key comparison mirrors `orderBy(desc(pinned), desc(enteredInboxAt), desc(id))`.
	const before = or(
		gt(item.pinned, current.pinned),
		and(
			eq(item.pinned, current.pinned),
			or(
				gt(item.enteredInboxAt, current.enteredInboxAt),
				and(eq(item.enteredInboxAt, current.enteredInboxAt), gt(item.id, current.id))
			)
		)
	)!;
	const after = or(
		lt(item.pinned, current.pinned),
		and(
			eq(item.pinned, current.pinned),
			or(
				lt(item.enteredInboxAt, current.enteredInboxAt),
				and(eq(item.enteredInboxAt, current.enteredInboxAt), lt(item.id, current.id))
			)
		)
	)!;

	const rank = db
		.select({
			total: count(),
			before: sql<number>`coalesce(sum(case when ${before} then 1 else 0 end), 0)`
		})
		.from(item)
		.where(and(...scope))
		.get();

	// Ascending key order picks the row closest to `current` from the set above it; the next one
	// is the closest row from the set below it in the list's own order.
	const prev = db
		.select({ id: item.id })
		.from(item)
		.where(and(...scope, before))
		.orderBy(item.pinned, item.enteredInboxAt, item.id)
		.limit(1)
		.get();
	const next = db
		.select({ id: item.id })
		.from(item)
		.where(and(...scope, after))
		.orderBy(desc(item.pinned), desc(item.enteredInboxAt), desc(item.id))
		.limit(1)
		.get();

	return {
		index: Number(rank?.before ?? 0) + 1,
		total: Number(rank?.total ?? 0),
		prevId: prev?.id ?? null,
		nextId: next?.id ?? null
	};
}
