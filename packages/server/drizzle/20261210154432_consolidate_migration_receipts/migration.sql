-- The baseline reuses the last applied migration name so installed databases skip its DDL.
-- Compact only the migrator's receipts, keeping the baseline alongside any later migrations.
DELETE FROM __drizzle_migrations WHERE name < '20261205051416_workflow-listing';
--> statement-breakpoint
UPDATE __drizzle_migrations
SET id = 1, hash = 'eaa7ac933768d31781e426f06d41b39686c6afe41b012a27322d0e565b43dd5a'
WHERE name = '20261205051416_workflow-listing'
  AND (id <> 1 OR hash <> 'eaa7ac933768d31781e426f06d41b39686c6afe41b012a27322d0e565b43dd5a');
