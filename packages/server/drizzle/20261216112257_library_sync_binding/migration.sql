CREATE TABLE `sync_binding` (
	`id` integer PRIMARY KEY,
	`provider` text NOT NULL,
	`url` text NOT NULL,
	`token` text NOT NULL,
	`database_name` text NOT NULL,
	CONSTRAINT "sync_binding_singleton" CHECK(id = 1),
	CONSTRAINT "sync_binding_provider" CHECK(provider IN ('turso'))
);
