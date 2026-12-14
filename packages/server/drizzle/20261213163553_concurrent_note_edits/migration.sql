DROP INDEX IF EXISTS `message_versions_message_id_number_unique`;--> statement-breakpoint
CREATE INDEX `message_versions_history_idx` ON `message_versions` (`message_id`,`number`);
--> statement-breakpoint
-- A joining device replays the baseline against existing siblings. Creating the old unique
-- index even temporarily rejects that replay. Recognize only the previous baseline receipts.
UPDATE __drizzle_migrations
SET hash = 'eaa7ac933768d31781e426f06d41b39686c6afe41b012a27322d0e565b43dd5a'
WHERE name = '20261205051416_workflow-listing'
  AND hash = 'f1052713bf8305849d43736ca4211225ef1593ca880102ea227eae8b5d1aa5dc';
--> statement-breakpoint
UPDATE __drizzle_migrations
SET hash = '71a3d27319cf251a1d1940d08f56c0bde39f033275fd36bc2073acae37359998'
WHERE name = '20261210154432_consolidate_migration_receipts'
  AND hash = '2aa4be623e1f045f06de5870842657fc7b9ea8e928bf855fb372f31e2e27bdb2';
--> statement-breakpoint
UPDATE __drizzle_migrations
SET hash = '27543ff54d6d43a21f0759c1d8eda5e35a10c150392688540e41ffe03976d7f1'
WHERE name = '20261213160814_retire_full_text_search'
  AND hash = '43456ce992ad4886fdd23468d7ca29ccf8bab1cd38a1879d8626314a4ab5a835';
