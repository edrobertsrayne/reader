import { inArray, sql } from 'drizzle-orm';
import {
	buildMatchQuery,
	HIGHLIGHT_CLOSE,
	HIGHLIGHT_OPEN,
	renderHighlighted
} from '#lib/search.ts';
import { hostname } from '#lib/format.ts';
import { db } from './db/index.ts';
import { item, type Item } from './db/schema.ts';

/** Results per page, matching the item lists. */
export const SEARCH_PAGE_SIZE = 50;

/** Column weights: title beats author beats site beats body; the URL is the weakest signal. */
const BM25_WEIGHTS = sql.raw('10, 5, 3, 1, 0.4');

export type SearchHit = {
	item: Item;
	/** Escaped HTML with `<mark>` around matching words, taken from the best-matching column. */
	snippetHtml: string | null;
	/** Escaped HTML of the title with matching words marked. */
	titleHtml: string;
};

export type SearchPage = {
	query: string;
	hits: SearchHit[];
	nextCursor: string | null;
};

type SearchRow = { id: string; rank: number; snippet: string; title: string };
type Cursor = { rank: number; id: string };

function encodeCursor(row: SearchRow): string {
	return `${row.rank}_${row.id}`;
}

function decodeCursor(value: string | null | undefined): Cursor | null {
	if (!value) return null;

	const separator = value.indexOf('_');
	if (separator <= 0) return null;

	const rank = Number(value.slice(0, separator));
	const id = value.slice(separator + 1);
	if (!Number.isFinite(rank) || !id) return null;

	return { rank, id };
}

/**
 * Full-text search across every item state and source. The FTS5 table is maintained by triggers,
 * so newly saved or newly extracted articles are searchable immediately. Odd input is quoted by
 * `buildMatchQuery`; a query FTS still rejects degrades to no results rather than an error page.
 */
export function searchItems(userId: string, query: string, cursor?: string | null): SearchPage {
	const match = buildMatchQuery(query);
	if (!match) return { query, hits: [], nextCursor: null };

	const after = decodeCursor(cursor);
	const cursorFilter = after
		? sql`AND (rank > ${after.rank} OR (rank = ${after.rank} AND id > ${after.id}))`
		: sql``;

	let rows: SearchRow[];
	try {
		rows = db.all<SearchRow>(sql`
			SELECT * FROM (
				SELECT
					item.id AS id,
					bm25(item_fts, ${BM25_WEIGHTS}) AS rank,
					snippet(item_fts, -1, ${HIGHLIGHT_OPEN}, ${HIGHLIGHT_CLOSE}, '…', 32) AS snippet,
					highlight(item_fts, 0, ${HIGHLIGHT_OPEN}, ${HIGHLIGHT_CLOSE}) AS title
				FROM item_fts
				JOIN item ON item.rowid = item_fts.rowid
				WHERE item_fts MATCH ${match} AND item.user_id = ${userId}
			)
			WHERE 1 ${cursorFilter}
			ORDER BY rank, id
			LIMIT ${SEARCH_PAGE_SIZE + 1}
		`);
	} catch (error) {
		if (error instanceof Error && /fts5|syntax error|unterminated/i.test(error.message)) {
			return { query, hits: [], nextCursor: null };
		}
		throw error;
	}

	const hasMore = rows.length > SEARCH_PAGE_SIZE;
	const pageRows = hasMore ? rows.slice(0, SEARCH_PAGE_SIZE) : rows;
	if (pageRows.length === 0) return { query, hits: [], nextCursor: null };

	const ids = pageRows.map((row) => row.id);
	const items = db.select().from(item).where(inArray(item.id, ids)).all();
	const byId = new Map(items.map((entry) => [entry.id, entry]));

	const hits: SearchHit[] = [];
	for (const row of pageRows) {
		const found = byId.get(row.id);
		if (!found) continue;
		// A URL-only hit has no title column to highlight; show where it came from instead.
		const title = found.title.trim() ? row.title : hostname(found.url);
		hits.push({
			item: found,
			snippetHtml: row.snippet && row.snippet !== row.title ? renderHighlighted(row.snippet) : null,
			titleHtml: renderHighlighted(title)
		});
	}

	const last = pageRows[pageRows.length - 1];
	return {
		query,
		hits,
		nextCursor: hasMore && last ? encodeCursor(last) : null
	};
}
