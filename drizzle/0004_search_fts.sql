-- Full-text search over every item: title, author, site, article text and URL.
-- A normal (not external-content) FTS5 table keeps snippet() simple and avoids OLD-value deletes.
CREATE VIRTUAL TABLE IF NOT EXISTS `item_fts` USING fts5(
	item_id UNINDEXED,
	title,
	author,
	site,
	text,
	url,
	tokenize = 'unicode61 remove_diacritics 2'
);
--> statement-breakpoint
-- New item rows are indexed immediately; article text arrives later via item_content.
CREATE TRIGGER IF NOT EXISTS `item_fts_item_ai` AFTER INSERT ON `item` BEGIN
	INSERT INTO item_fts (item_id, title, author, site, text, url)
	VALUES (
		new.id,
		coalesce(new.title, ''),
		coalesce(new.author, ''),
		coalesce(new.site_name, ''),
		coalesce((SELECT text FROM item_content WHERE item_id = new.id), ''),
		coalesce(new.url, '')
	);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `item_fts_item_au` AFTER UPDATE OF title, author, site_name, url ON `item` BEGIN
	DELETE FROM item_fts WHERE item_id = old.id;
	INSERT INTO item_fts (item_id, title, author, site, text, url)
	VALUES (
		new.id,
		coalesce(new.title, ''),
		coalesce(new.author, ''),
		coalesce(new.site_name, ''),
		coalesce((SELECT text FROM item_content WHERE item_id = new.id), ''),
		coalesce(new.url, '')
	);
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `item_fts_item_ad` AFTER DELETE ON `item` BEGIN
	DELETE FROM item_fts WHERE item_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `item_fts_content_ai` AFTER INSERT ON `item_content` BEGIN
	DELETE FROM item_fts WHERE item_id = new.item_id;
	INSERT INTO item_fts (item_id, title, author, site, text, url)
	SELECT
		new.item_id,
		coalesce(item.title, ''),
		coalesce(item.author, ''),
		coalesce(item.site_name, ''),
		coalesce(new.text, ''),
		coalesce(item.url, '')
	FROM item WHERE item.id = new.item_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `item_fts_content_au` AFTER UPDATE OF text ON `item_content` BEGIN
	DELETE FROM item_fts WHERE item_id = new.item_id;
	INSERT INTO item_fts (item_id, title, author, site, text, url)
	SELECT
		new.item_id,
		coalesce(item.title, ''),
		coalesce(item.author, ''),
		coalesce(item.site_name, ''),
		coalesce(new.text, ''),
		coalesce(item.url, '')
	FROM item WHERE item.id = new.item_id;
END;
--> statement-breakpoint
CREATE TRIGGER IF NOT EXISTS `item_fts_content_ad` AFTER DELETE ON `item_content` BEGIN
	DELETE FROM item_fts WHERE item_id = old.item_id;
	INSERT INTO item_fts (item_id, title, author, site, text, url)
	SELECT
		old.item_id,
		coalesce(item.title, ''),
		coalesce(item.author, ''),
		coalesce(item.site_name, ''),
		'',
		coalesce(item.url, '')
	FROM item WHERE item.id = old.item_id;
END;
--> statement-breakpoint
-- Backfill everything that already existed before this migration.
INSERT INTO item_fts (item_id, title, author, site, text, url)
SELECT
	item.id,
	coalesce(item.title, ''),
	coalesce(item.author, ''),
	coalesce(item.site_name, ''),
	coalesce(item_content.text, ''),
	coalesce(item.url, '')
FROM item
LEFT JOIN item_content ON item_content.item_id = item.id;
