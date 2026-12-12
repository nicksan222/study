-- The baseline reuses the last applied migration name so installed databases skip its DDL.
-- Compact only the migrator's receipts, keeping the baseline alongside any later migrations.
DELETE FROM __drizzle_migrations WHERE name < '20261205051416_workflow-listing';
--> statement-breakpoint
UPDATE __drizzle_migrations
SET id = 1, hash = '1913e639009ee87ebb01b8d6f492144e43f60529b02f13ce82a545c350e18917'
WHERE name = '20261205051416_workflow-listing';
--> statement-breakpoint
-- Install the note-title index on both fresh and previously populated catalogs.
DROP TRIGGER IF EXISTS catalog_note_delete;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_note_insert;
--> statement-breakpoint
DROP TRIGGER IF EXISTS catalog_note_update;
--> statement-breakpoint
UPDATE catalog_fts SET kind = 'note' WHERE kind = 'session';
--> statement-breakpoint
CREATE TRIGGER catalog_note_delete AFTER DELETE ON notes BEGIN
    DELETE FROM catalog_fts WHERE kind = 'note' AND target_id = old.id;
END;
--> statement-breakpoint
CREATE TRIGGER catalog_note_insert AFTER INSERT ON notes BEGIN
    INSERT INTO catalog_fts VALUES (new.title, 'note', new.id, NULL);
END;
--> statement-breakpoint
CREATE TRIGGER catalog_note_update AFTER UPDATE OF title ON notes BEGIN
    DELETE FROM catalog_fts WHERE kind = 'note' AND target_id = old.id;
    INSERT INTO catalog_fts VALUES (new.title, 'note', new.id, NULL);
END;
