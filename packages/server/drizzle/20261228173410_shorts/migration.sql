CREATE TABLE `short_requests` (
	`id` text PRIMARY KEY,
	`project_id` integer,
	`topic` text NOT NULL,
	`inputs` text NOT NULL,
	`style` text NOT NULL,
	`sequence` text,
	`event_id` text NOT NULL,
	`error_kind` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_short_requests_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE SET NULL,
	CONSTRAINT "short_requests_inputs_check" CHECK(json_valid("inputs"))
);
--> statement-breakpoint
CREATE TABLE `short_videos` (
	`short_id` integer PRIMARY KEY,
	`event_id` text NOT NULL,
	`style` text NOT NULL,
	`duration_ms` integer NOT NULL,
	`voiced` integer NOT NULL,
	`poster` blob NOT NULL,
	`video` blob NOT NULL,
	CONSTRAINT `fk_short_videos_short_id_shorts_id_fk` FOREIGN KEY (`short_id`) REFERENCES `shorts`(`id`) ON DELETE CASCADE,
	CONSTRAINT "short_videos_video_check" CHECK(length("video") > 0),
	CONSTRAINT "short_videos_duration_check" CHECK("duration_ms" > 0)
);
--> statement-breakpoint
CREATE TABLE `shorts` (
	`id` integer PRIMARY KEY AUTOINCREMENT,
	`request_id` text NOT NULL,
	`title` text NOT NULL,
	`style` text NOT NULL,
	`language` text NOT NULL,
	`part` integer NOT NULL,
	`parts` integer NOT NULL,
	`position` integer NOT NULL,
	`left_out` integer DEFAULT '0' NOT NULL,
	`pages` text NOT NULL,
	`pictures` text NOT NULL,
	`event_id` text NOT NULL,
	`error_kind` text,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_shorts_request_id_short_requests_id_fk` FOREIGN KEY (`request_id`) REFERENCES `short_requests`(`id`) ON DELETE CASCADE,
	CONSTRAINT "shorts_part_check" CHECK("part" BETWEEN 1 AND "parts"),
	CONSTRAINT "shorts_pages_check" CHECK(json_valid("pages") AND json_valid("pictures"))
);
--> statement-breakpoint
CREATE INDEX `short_requests_created` ON `short_requests` (`created_at`);--> statement-breakpoint
CREATE INDEX `short_requests_project` ON `short_requests` (`project_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `shorts_request_position` ON `shorts` (`request_id`,`position`);