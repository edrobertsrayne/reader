CREATE TABLE `item` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`url` text NOT NULL,
	`normalized_url` text NOT NULL,
	`feed_id` text,
	`guid` text,
	`title` text DEFAULT '' NOT NULL,
	`author` text,
	`site_name` text,
	`excerpt` text,
	`lead_image_url` text,
	`word_count` integer,
	`published_at` integer,
	`saved_at` integer,
	`entered_inbox_at` integer NOT NULL,
	`state` text DEFAULT 'inbox' NOT NULL,
	`snooze_until` integer,
	`done_reason` text,
	`pinned` integer DEFAULT false NOT NULL,
	`read_at` integer,
	`progress` real DEFAULT 0 NOT NULL,
	`extract_status` text DEFAULT 'pending' NOT NULL,
	`extract_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `item_user_normalized_idx` ON `item` (`user_id`,`normalized_url`);--> statement-breakpoint
CREATE INDEX `item_inbox_idx` ON `item` (`user_id`,`state`,`entered_inbox_at`);--> statement-breakpoint
CREATE TABLE `item_content` (
	`item_id` text PRIMARY KEY NOT NULL,
	`html` text NOT NULL,
	`text` text NOT NULL,
	`extractor` text NOT NULL,
	`extracted_at` integer NOT NULL,
	FOREIGN KEY (`item_id`) REFERENCES `item`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `job` (
	`id` text PRIMARY KEY NOT NULL,
	`kind` text NOT NULL,
	`payload` text NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`attempts` integer DEFAULT 0 NOT NULL,
	`run_at` integer NOT NULL,
	`last_error` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `job_due_idx` ON `job` (`status`,`run_at`);