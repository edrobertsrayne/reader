CREATE TABLE `feed_seen` (
	`feed_id` text NOT NULL,
	`guid` text,
	`normalized_url` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`feed_id`) REFERENCES `feed`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feed_seen_feed_guid_idx` ON `feed_seen` (`feed_id`,`guid`);--> statement-breakpoint
CREATE UNIQUE INDEX `feed_seen_feed_url_idx` ON `feed_seen` (`feed_id`,`normalized_url`);