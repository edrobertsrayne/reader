CREATE TABLE `settings` (
	`user_id` text PRIMARY KEY NOT NULL,
	`theme` text DEFAULT 'system' NOT NULL,
	`sidebar_open` integer DEFAULT true NOT NULL,
	`info_open` integer DEFAULT true NOT NULL,
	`timezone` text DEFAULT '' NOT NULL,
	`typography` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
