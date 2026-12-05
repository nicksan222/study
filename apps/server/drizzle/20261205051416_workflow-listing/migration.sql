DROP INDEX IF EXISTS `workflow_instances_order_idx`;--> statement-breakpoint
CREATE INDEX `workflow_instances_admission_idx` ON `workflow_instances` (`created_at`);--> statement-breakpoint
CREATE INDEX `workflow_instances_correlation_idx` ON `workflow_instances` (json_extract("input", '$.event.correlationId'),`created_at`);