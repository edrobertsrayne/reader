UPDATE `job` SET `kind` = 'expire_inbound_raw' WHERE `kind` = 'expire_feed_items' AND `status` IN ('queued', 'running');--> statement-breakpoint
ALTER TABLE `feed` DROP COLUMN `auto_done_days`;--> statement-breakpoint
ALTER TABLE `item` DROP COLUMN `done_reason`;