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
SET hash = 'eaa7ac933768d31781e426f06d41b39686c6afe41b012a27322d0e565b43dd5a'
WHERE name = '20261205051416_workflow-listing'
  AND hash = '1913e639009ee87ebb01b8d6f492144e43f60529b02f13ce82a545c350e18917';
--> statement-breakpoint
UPDATE __drizzle_migrations
SET hash = '71a3d27319cf251a1d1940d08f56c0bde39f033275fd36bc2073acae37359998'
WHERE name = '20261210154432_consolidate_migration_receipts'
  AND hash = '0ead95f445df611101629715416c63b14c954b7aaf5e6d8aa8830abcc1df7e6d';
