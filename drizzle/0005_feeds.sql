CREATE TABLE `feed` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`url` text NOT NULL,
	`site_url` text,
	`title` text DEFAULT '' NOT NULL,
	`custom_title` text,
	`favicon_png` blob,
	`auto_done_days` integer DEFAULT 30,
	`etag` text,
	`last_modified` text,
	`last_polled_at` integer,
	`next_poll_at` integer,
	`error_count` integer DEFAULT 0 NOT NULL,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feed_user_url_idx` ON `feed` (`user_id`,`url`);--> statement-breakpoint
CREATE INDEX `feed_due_idx` ON `feed` (`next_poll_at`);--> statement-breakpoint
ALTER TABLE `item` ADD `source_name` text;--> statement-breakpoint
ALTER TABLE `item` ADD `source_favicon_png` blob;--> statement-breakpoint
CREATE UNIQUE INDEX `item_feed_guid_idx` ON `item` (`feed_id`,`guid`);--> statement-breakpoint
CREATE INDEX `item_feed_idx` ON `item` (`feed_id`,`entered_inbox_at`);