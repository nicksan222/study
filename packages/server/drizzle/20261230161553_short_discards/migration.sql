CREATE TABLE `short_discards` (
	`id` text PRIMARY KEY,
	`project_id` integer NOT NULL,
	`inputs` text NOT NULL,
	`created_at` integer NOT NULL,
	CONSTRAINT `fk_short_discards_project_id_projects_id_fk` FOREIGN KEY (`project_id`) REFERENCES `projects`(`id`) ON DELETE CASCADE,
	CONSTRAINT "short_discards_inputs_check" CHECK(json_valid("inputs"))
);
--> statement-breakpoint
CREATE INDEX `short_discards_project` ON `short_discards` (`project_id`);