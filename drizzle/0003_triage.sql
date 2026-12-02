CREATE TABLE `undo` (
	`user_id` text PRIMARY KEY NOT NULL,
	`token` text NOT NULL,
	`rows` text NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `item` ADD `done_at` integer;--> statement-breakpoint
CREATE INDEX `item_done_idx` ON `item` (`user_id`,`state`,`done_at`);--> statement-breakpoint
CREATE INDEX `item_snooze_idx` ON `item` (`state`,`snooze_until`);