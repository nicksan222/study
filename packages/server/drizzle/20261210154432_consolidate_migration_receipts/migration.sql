-- The baseline reuses the last applied migration name so installed databases skip its DDL.
-- Compact only the migrator's receipts, keeping the baseline alongside any later migrations.
DELETE FROM __drizzle_migrations WHERE name < '20261205051416_workflow-listing';
--> statement-breakpoint
UPDATE __drizzle_migrations
SET id = 1, hash = 'f1052713bf8305849d43736ca4211225ef1593ca880102ea227eae8b5d1aa5dc'
WHERE name = '20261205051416_workflow-listing'
  AND (id <> 1 OR hash <> 'f1052713bf8305849d43736ca4211225ef1593ca880102ea227eae8b5d1aa5dc');
