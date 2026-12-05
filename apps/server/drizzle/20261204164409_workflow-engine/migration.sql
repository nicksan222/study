CREATE TABLE `workflow_agent_runs` (
	`run_id` text PRIMARY KEY,
	`instance_id` text NOT NULL,
	`step` text NOT NULL,
	`attempt` integer NOT NULL,
	`agent_id` text NOT NULL,
	`phase` text DEFAULT 'generating' NOT NULL,
	`mode` text NOT NULL,
	`status` text NOT NULL,
	`failure_kind` text,
	`text` text DEFAULT '' NOT NULL,
	`tools` text DEFAULT '[]' NOT NULL,
	`trace` text,
	`revision` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT `fk_workflow_agent_runs_instance_id_workflow_instances_id_fk` FOREIGN KEY (`instance_id`) REFERENCES `workflow_instances`(`id`) ON DELETE CASCADE,
	CONSTRAINT "workflow_agent_runs_phase_check" CHECK("phase" IN ('generating', 'preparing', 'compacting')),
	CONSTRAINT "workflow_agent_runs_mode_check" CHECK("mode" IN ('text', 'object')),
	CONSTRAINT "workflow_agent_runs_status_check" CHECK("status" IN ('running', 'completed', 'failed', 'cancelled')),
	CONSTRAINT "workflow_agent_runs_tools_check" CHECK(json_valid("tools")),
	CONSTRAINT "workflow_agent_runs_trace_check" CHECK("trace" IS NULL OR json_valid("trace"))
);
--> statement-breakpoint
CREATE TABLE `workflow_instances` (
	`id` text PRIMARY KEY,
	`workflow` text NOT NULL,
	`version` integer NOT NULL,
	`parent_id` text,
	`parent_close` text,
	`concurrency_key` text,
	`rate_limit_key` text,
	`priority` integer DEFAULT 0 NOT NULL,
	`schedule_id` text,
	`scheduled_at` integer,
	`status` text NOT NULL,
	`input` text,
	`output` text,
	`error` text,
	`custom_status` text,
	`wake_at` integer,
	`lease_owner` text,
	`lease_token` text,
	`lease_until` integer,
	`cancel_requested` integer DEFAULT 0 NOT NULL,
	`terminate_requested` integer DEFAULT 0 NOT NULL,
	`cancel_reason` text,
	`deadline` integer,
	`waits` text DEFAULT '[]' NOT NULL,
	`signal_cursor` integer NOT NULL,
	`runs` integer DEFAULT 0 NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "workflow_instances_version_check" CHECK("version" > 0),
	CONSTRAINT "workflow_instances_input_check" CHECK("input" IS NULL OR json_valid("input")),
	CONSTRAINT "workflow_instances_output_check" CHECK("output" IS NULL OR json_valid("output")),
	CONSTRAINT "workflow_instances_error_check" CHECK("error" IS NULL OR json_valid("error")),
	CONSTRAINT "workflow_instances_custom_status_check" CHECK("custom_status" IS NULL OR json_valid("custom_status")),
	CONSTRAINT "workflow_instances_waits_check" CHECK(json_valid("waits"))
);
--> statement-breakpoint
CREATE TABLE `workflow_journal` (
	`instance_id` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`entry` text NOT NULL,
	CONSTRAINT `workflow_journal_pk` PRIMARY KEY(`instance_id`, `name`),
	CONSTRAINT `fk_workflow_journal_instance_id_workflow_instances_id_fk` FOREIGN KEY (`instance_id`) REFERENCES `workflow_instances`(`id`) ON DELETE CASCADE,
	CONSTRAINT "workflow_journal_entry_check" CHECK(json_valid("entry"))
);
--> statement-breakpoint
CREATE TABLE `workflow_rate_windows` (
	`key` text PRIMARY KEY,
	`window_end` integer NOT NULL,
	`count` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `workflow_schedules` (
	`id` text PRIMARY KEY,
	`workflow` text NOT NULL,
	`declared` integer NOT NULL,
	`spec` text,
	`input` text,
	`paused` integer NOT NULL,
	`wake_at` integer,
	`state` text,
	`revision` integer NOT NULL,
	`lease_owner` text,
	`lease_token` text,
	`lease_until` integer,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	CONSTRAINT "workflow_schedules_spec_check" CHECK("spec" IS NULL OR json_valid("spec")),
	CONSTRAINT "workflow_schedules_input_check" CHECK("input" IS NULL OR json_valid("input")),
	CONSTRAINT "workflow_schedules_state_check" CHECK("state" IS NULL OR json_valid("state"))
);
--> statement-breakpoint
CREATE TABLE `workflow_signals` (
	`id` integer PRIMARY KEY,
	`name` text NOT NULL,
	`key` text,
	`dedupe_id` text,
	`payload` text,
	`created_at` integer NOT NULL,
	CONSTRAINT "workflow_signals_payload_check" CHECK("payload" IS NULL OR json_valid("payload"))
);
--> statement-breakpoint
CREATE INDEX `workflow_agent_runs_instance_idx` ON `workflow_agent_runs` (`instance_id`,`updated_at`);--> statement-breakpoint
CREATE INDEX `workflow_instances_due_idx` ON `workflow_instances` (`status`,`wake_at`);--> statement-breakpoint
CREATE INDEX `workflow_instances_order_idx` ON `workflow_instances` (`created_at`,`id`);--> statement-breakpoint
CREATE INDEX `workflow_instances_finished_idx` ON `workflow_instances` (`updated_at`,`id`);--> statement-breakpoint
CREATE INDEX `workflow_instances_parent_idx` ON `workflow_instances` (`parent_id`);--> statement-breakpoint
CREATE INDEX `workflow_instances_schedule_idx` ON `workflow_instances` (`schedule_id`);--> statement-breakpoint
CREATE INDEX `workflow_journal_order_idx` ON `workflow_journal` (`instance_id`,`position`);--> statement-breakpoint
CREATE INDEX `workflow_schedules_due_idx` ON `workflow_schedules` (`paused`,`wake_at`);--> statement-breakpoint
CREATE INDEX `workflow_signals_lookup_idx` ON `workflow_signals` (`name`,`key`,`id`);--> statement-breakpoint
CREATE UNIQUE INDEX `workflow_signals_dedupe_idx` ON `workflow_signals` (`name`,`dedupe_id`);