import Database from 'better-sqlite3';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

const migrations = readdirSync('drizzle');
const migrationFile = migrations.find((name) => name.endsWith('_search_fts.sql'));
if (!migrationFile) throw new Error('The search FTS migration is missing');

const sql = readFileSync(join('drizzle', migrationFile), 'utf8');
const statements = sql
	.split('--> statement-breakpoint')
	.map((statement) => statement.trim())
	.filter(Boolean);

let db: Database.Database;

function matches(term: string): string[] {
	return (
		db
			.prepare('SELECT item_id FROM item_fts WHERE item_fts MATCH ? ORDER BY bm25(item_fts)')
			.all(term) as Array<{ item_id: string }>
	).map((row) => row.item_id);
}

function insertItem(id: string, title: string, url = `https://example.com/${id}`): void {
	db.prepare('INSERT INTO item (id, title, author, site_name, url) VALUES (?, ?, ?, ?, ?)').run(
		id,
		title,
		'Ada Lovelace',
		'Fixture Journal',
		url
	);
}

beforeEach(() => {
	db = new Database(':memory:');
	db.pragma('foreign_keys = ON');
	db.exec(`
		CREATE TABLE item (
			id text PRIMARY KEY NOT NULL,
			title text NOT NULL DEFAULT '',
			author text,
			site_name text,
			url text NOT NULL
		);
		CREATE TABLE item_content (
			item_id text PRIMARY KEY NOT NULL,
			text text NOT NULL,
			FOREIGN KEY (item_id) REFERENCES item (id) ON DELETE CASCADE
		);
	`);
});

afterEach(() => {
	db.close();
});

describe('search FTS migration', () => {
	it('backs up existing items and article text', () => {
		insertItem('old', 'An Older Article');
		db.prepare('INSERT INTO item_content (item_id, text) VALUES (?, ?)').run(
			'old',
			'The archived body mentions a wombat.'
		);

		for (const statement of statements) db.exec(statement);

		expect(matches('wombat')).toEqual(['old']);
		expect(matches('older')).toEqual(['old']);
	});

	it('keeps title, author, site, body and URL in sync through triggers', () => {
		for (const statement of statements) db.exec(statement);

		insertItem('one', 'The Quiet Web');
		expect(matches('quiet')).toEqual(['one']);
		expect(matches('example')).toEqual(['one']);

		db.prepare('INSERT INTO item_content (item_id, text) VALUES (?, ?)').run(
			'one',
			'The body mentions SQLite WAL mode.'
		);
		expect(matches('sqlite')).toEqual(['one']);
		expect(matches('lovelace')).toEqual(['one']);

		db.prepare('UPDATE item_content SET text = ? WHERE item_id = ?').run(
			'The body now mentions a wombat.',
			'one'
		);
		expect(matches('sqlite')).toEqual([]);
		expect(matches('wombat')).toEqual(['one']);

		db.prepare('UPDATE item SET title = ? WHERE id = ?').run('A Louder Web', 'one');
		expect(matches('quiet')).toEqual([]);
		expect(matches('louder')).toEqual(['one']);

		db.prepare('DELETE FROM item_content WHERE item_id = ?').run('one');
		expect(matches('wombat')).toEqual([]);
		expect(matches('louder')).toEqual(['one']);
		expect(matches('one')).toEqual(['one']);

		db.prepare('DELETE FROM item WHERE id = ?').run('one');
		expect(matches('louder')).toEqual([]);
	});

	it('does not duplicate index rows when triggers fire repeatedly', () => {
		for (const statement of statements) db.exec(statement);

		insertItem('one', 'The Quiet Web');
		for (let index = 0; index < 3; index++) {
			db.prepare('INSERT OR REPLACE INTO item_content (item_id, text) VALUES (?, ?)').run(
				'one',
				`The body mentions a wombat (${index}).`
			);
		}

		const count = db
			.prepare('SELECT count(*) AS n FROM item_fts WHERE item_fts MATCH ?')
			.get('wombat') as { n: number };
		expect(count.n).toBe(1);
	});

	it('removes the index row when item deletion cascades to content', () => {
		for (const statement of statements) db.exec(statement);

		insertItem('one', 'The Quiet Web');
		db.prepare('INSERT INTO item_content (item_id, text) VALUES (?, ?)').run(
			'one',
			'The body mentions a wombat.'
		);

		db.prepare('DELETE FROM item WHERE id = ?').run('one');
		expect(matches('quiet')).toEqual([]);
		expect(matches('wombat')).toEqual([]);
	});

	it('ignores accents and case in both directions', () => {
		for (const statement of statements) db.exec(statement);

		insertItem('one', 'Café Culture');
		db.prepare('INSERT INTO item_content (item_id, text) VALUES (?, ?)').run(
			'one',
			'A naïve stroll past the café.'
		);

		expect(matches('cafe')).toEqual(['one']);
		expect(matches('café')).toEqual(['one']);
		expect(matches('naive')).toEqual(['one']);
		expect(matches('CAFÉ')).toEqual(['one']);
	});

	it('ranks a title match above a body match and keeps failed items searchable', () => {
		for (const statement of statements) db.exec(statement);

		insertItem('title', 'Zebra Science', 'https://example.com/title');
		db.prepare('INSERT INTO item_content (item_id, text) VALUES (?, ?)').run(
			'title',
			'An unrelated body.'
		);

		insertItem('body', 'Another Article', 'https://example.com/body');
		db.prepare('INSERT INTO item_content (item_id, text) VALUES (?, ?)').run(
			'body',
			'A study of the zebra.'
		);

		// Failed extraction: no item_content at all.
		insertItem('failed', 'No Extractable Text', 'https://example.com/broken-url-token');

		expect(matches('zebra')).toEqual(['title', 'body']);
		expect(matches('extractable')).toEqual(['failed']);
		expect(matches('"broken-url"')).toEqual(['failed']);
	});

	it('produces snippets with the configured markers', () => {
		for (const statement of statements) db.exec(statement);

		insertItem('one', 'The Quiet Web');
		db.prepare('INSERT INTO item_content (item_id, text) VALUES (?, ?)').run(
			'one',
			'The body mentions SQLite WAL mode.'
		);

		const row = db
			.prepare(
				`SELECT snippet(item_fts, -1, ?, ?, '…', 10) AS snippet FROM item_fts WHERE item_fts MATCH ?`
			)
			.get('\u0001', '\u0002', 'sqlite') as { snippet: string };
		expect(row.snippet).toContain('\u0001SQLite\u0002');
		expect(row.snippet).toContain('WAL');
	});
});
