ALTER TABLE `workflow_instances` ADD `device` text DEFAULT 'local' NOT NULL;--> statement-breakpoint
ALTER TABLE `workflow_signals` ADD `device` text DEFAULT 'local' NOT NULL;--> statement-breakpoint
DROP INDEX `workflow_instances_due_idx`;--> statement-breakpoint
CREATE INDEX `workflow_instances_due_idx` ON `workflow_instances` (`device`,`status`,`wake_at`);--> statement-breakpoint
DROP INDEX `workflow_signals_lookup_idx`;--> statement-breakpoint
CREATE INDEX `workflow_signals_lookup_idx` ON `workflow_signals` (`device`,`name`,`key`,`id`);--> statement-breakpoint
DROP INDEX `workflow_signals_dedupe_idx`;--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_signals_dedupe_idx` ON `workflow_signals` (`device`,`name`,`dedupe_id`);
