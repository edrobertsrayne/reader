CREATE TABLE `inbound_block` (
	`user_id` text NOT NULL,
	`sender_key` text NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbound_block_idx` ON `inbound_block` (`user_id`,`sender_key`);--> statement-breakpoint
CREATE TABLE `inbound_message` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`message_id` text NOT NULL,
	`envelope_from` text,
	`envelope_to` text NOT NULL,
	`raw` blob,
	`status` text NOT NULL,
	`subject` text,
	`sender` text,
	`sender_key` text,
	`item_id` text,
	`error` text,
	`received_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `user`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `inbound_user_message_idx` ON `inbound_message` (`user_id`,`message_id`);--> statement-breakpoint
CREATE INDEX `inbound_received_idx` ON `inbound_message` (`user_id`,`received_at`);--> statement-breakpoint
ALTER TABLE `feed` ADD `kind` text DEFAULT 'rss' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `inbound_token` text;--> statement-breakpoint
CREATE UNIQUE INDEX `settings_inbound_token_idx` ON `settings` (`inbound_token`);