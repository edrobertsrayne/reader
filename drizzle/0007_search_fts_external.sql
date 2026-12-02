-- Search FTS redesign: external-content table keyed by `item.rowid`.
--
-- `item.rowid` is the stable key used by the index. SQLite may renumber rowids during VACUUM,
-- so this app never vacuums; if a VACUUM is ever needed, rebuild this index afterwards
-- (`INSERT INTO item_fts(item_fts) VALUES('rebuild')`). The content table is a view that joins
-- the item with its article text, so the index stores terms only and snippet() still reads the
-- original text.
DROP TRIGGER IF EXISTS `item_fts_item_ai`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `item_fts_item_au`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `item_fts_item_ad`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `item_fts_content_ai`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `item_fts_content_au`;
--> statement-breakpoint
DROP TRIGGER IF EXISTS `item_fts_content_ad`;
--> statement-breakpoint
DROP TABLE IF EXISTS `item_fts`;
--> statement-breakpoint
DROP VIEW IF EXISTS `item_search`;
--> statement-breakpoint
CREATE VIEW `item_search` AS
SELECT
	item.rowid AS rowid,
	item.title AS title,
	item.author AS author,
	item.site_name AS site,
	coalesce(item_content.text, '') AS text,
	item.url AS url
FROM item
LEFT JOIN item_content ON item_content.item_id = item.id;
--> statement-breakpoint
CREATE VIRTUAL TABLE `item_fts` USING fts5(
	title,
	author,
	site,
	text,
	url,
	content = 'item_search',
	content_rowid = 'rowid',
	tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
-- Title, author, site and URL live on the item. A new row has no article text yet.
CREATE TRIGGER `item_fts_item_ai` AFTER INSERT ON item BEGIN
	INSERT INTO item_fts (rowid, title, author, site, text, url)
	VALUES (
		new.rowid,
		coalesce(new.title, ''),
		coalesce(new.author, ''),
		coalesce(new.site_name, ''),
		coalesce((SELECT text FROM item_content WHERE item_id = new.id), ''),
		coalesce(new.url, '')
	);
END;
--> statement-breakpoint
-- Capture the old values before the row and its content are gone, so the delete command matches
-- what was indexed.
CREATE TRIGGER `item_fts_item_bd` BEFORE DELETE ON item BEGIN
	INSERT INTO item_fts (item_fts, rowid, title, author, site, text, url)
	VALUES (
		'delete',
		old.rowid,
		coalesce(old.title, ''),
		coalesce(old.author, ''),
		coalesce(old.site_name, ''),
		coalesce((SELECT text FROM item_content WHERE item_id = old.id), ''),
		coalesce(old.url, '')
	);
END;
--> statement-breakpoint
CREATE TRIGGER `item_fts_item_au` AFTER UPDATE OF title, author, site_name, url ON item BEGIN
	INSERT INTO item_fts (item_fts, rowid, title, author, site, text, url)
	VALUES (
		'delete',
		old.rowid,
		coalesce(old.title, ''),
		coalesce(old.author, ''),
		coalesce(old.site_name, ''),
		coalesce((SELECT text FROM item_content WHERE item_id = old.id), ''),
		coalesce(old.url, '')
	);
	INSERT INTO item_fts (rowid, title, author, site, text, url)
	VALUES (
		new.rowid,
		coalesce(new.title, ''),
		coalesce(new.author, ''),
		coalesce(new.site_name, ''),
		coalesce((SELECT text FROM item_content WHERE item_id = new.id), ''),
		coalesce(new.url, '')
	);
END;
--> statement-breakpoint
-- Article text arrives after extraction. The upsert path fires the update trigger.
CREATE TRIGGER `item_fts_content_ai` AFTER INSERT ON item_content BEGIN
	INSERT INTO item_fts (rowid, title, author, site, text, url)
	SELECT
		item.rowid,
		coalesce(item.title, ''),
		coalesce(item.author, ''),
		coalesce(item.site_name, ''),
		coalesce(new.text, ''),
		coalesce(item.url, '')
	FROM item
	WHERE item.id = new.item_id;
END;
--> statement-breakpoint
CREATE TRIGGER `item_fts_content_au` AFTER UPDATE OF text ON item_content BEGIN
	INSERT INTO item_fts (item_fts, rowid, title, author, site, text, url)
	SELECT
		'delete',
		item.rowid,
		coalesce(item.title, ''),
		coalesce(item.author, ''),
		coalesce(item.site_name, ''),
		coalesce(old.text, ''),
		coalesce(item.url, '')
	FROM item
	WHERE item.id = old.item_id;
	INSERT INTO item_fts (rowid, title, author, site, text, url)
	SELECT
		item.rowid,
		coalesce(item.title, ''),
		coalesce(item.author, ''),
		coalesce(item.site_name, ''),
		coalesce(new.text, ''),
		coalesce(item.url, '')
	FROM item
	WHERE item.id = new.item_id;
END;
--> statement-breakpoint
-- Deleting content while the item remains (not the cascade path) keeps the item searchable by its
-- metadata, with an empty text column.
CREATE TRIGGER `item_fts_content_ad` AFTER DELETE ON item_content
WHEN EXISTS (SELECT 1 FROM item WHERE id = old.item_id)
BEGIN
	INSERT INTO item_fts (item_fts, rowid, title, author, site, text, url)
	SELECT
		'delete',
		item.rowid,
		coalesce(item.title, ''),
		coalesce(item.author, ''),
		coalesce(item.site_name, ''),
		coalesce(old.text, ''),
		coalesce(item.url, '')
	FROM item
	WHERE item.id = old.item_id;
	INSERT INTO item_fts (rowid, title, author, site, text, url)
	SELECT
		item.rowid,
		coalesce(item.title, ''),
		coalesce(item.author, ''),
		coalesce(item.site_name, ''),
		'',
		coalesce(item.url, '')
	FROM item
	WHERE item.id = old.item_id;
END;
--> statement-breakpoint
-- Backfill every item and its extracted text into the new index.
INSERT INTO item_fts (rowid, title, author, site, text, url)
SELECT rowid, title, author, site, text, url FROM item_search;
