-- Fresh databases omit FTS5. On existing libraries remove only the derived indexes and their writers.
DROP TRIGGER IF EXISTS catalog_native_material_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_native_material_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_native_question_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_native_version_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_native_version_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_native_version_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_note_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_note_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_note_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_project_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_project_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_project_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_source_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_source_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_source_update;
--> statement-breakpoint
DROP TRIGGER IF EXISTS chunks_fts_ad;
--> statement-breakpoint
DROP TRIGGER IF EXISTS chunks_fts_ai;
--> statement-breakpoint
DROP TRIGGER IF EXISTS chunks_fts_au;
--> statement-breakpoint
DROP TRIGGER IF EXISTS material_deletion_search;
--> statement-breakpoint
DROP TRIGGER IF EXISTS message_fts_ad;
--> statement-breakpoint
DROP TRIGGER IF EXISTS message_fts_ai;
--> statement-breakpoint
DROP TRIGGER IF EXISTS message_fts_finish;
--> statement-breakpoint
DROP TABLE IF EXISTS catalog_fts;
--> statement-breakpoint
DROP TABLE IF EXISTS chunks_fts;
--> statement-breakpoint
DROP TABLE IF EXISTS message_fts;
--> statement-breakpoint
-- Match the FTS-free baseline for snapshot validation without accepting unknown receipt hashes.
UPDATE __drizzle_migrations
SET hash = 'f1052713bf8305849d43736ca4211225ef1593ca880102ea227eae8b5d1aa5dc'
WHERE name = '20261205051416_workflow-listing'
  AND hash = '1913e639009ee87ebb01b8d6f492144e43f60529b02f13ce82a545c350e18917';
--> statement-breakpoint
UPDATE __drizzle_migrations
SET hash = '2aa4be623e1f045f06de5870842657fc7b9ea8e928bf855fb372f31e2e27bdb2'
WHERE name = '20261210154432_consolidate_migration_receipts'
  AND hash = '0ead95f445df611101629715416c63b14c954b7aaf5e6d8aa8830abcc1df7e6d';
