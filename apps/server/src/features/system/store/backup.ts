/** @file Counts application content for managed backup descriptors and replacement previews. */

import type { backupScopeSchema } from '@study/contracts';
import { sql } from '@study/db';
import type { SQL } from '@study/db';
import { requireRow } from '@study/server';
import type { StoreResources } from '@study/server';

/** Backup scope row access over one transaction. */
export function makeBackupRows({ db }: StoreResources) {
  const count = (query: SQL) => Number(requireRow(db.orm.get<{ n: bigint }>(query)).n);

  return {
    backupScope() {
      return {
        materials: count(sql`SELECT count(*) n FROM materials`),
        versions: count(sql`SELECT count(*) n FROM material_versions`),
        pages: count(sql`SELECT count(*) n FROM pages`),
        pageVersions: count(sql`SELECT count(*) n FROM page_versions`),
        extractions: count(sql`SELECT count(*) n FROM source_extraction_revisions`),
        pageRetirements: count(sql`SELECT count(*) n FROM page_retirements`),
        sources: count(sql`SELECT count(*) n FROM sources`),
        collections: count(sql`SELECT count(*) n FROM projects`),
        notes: count(sql`SELECT count(*) n FROM notes`),
        annotations: count(sql`SELECT count(*) n FROM page_annotations`),
        quizAttempts: count(sql`SELECT count(*) n FROM material_quiz_attempts`),
        cardReviews: count(sql`SELECT count(*) n FROM material_card_reviews`),
        practiceSlots: count(sql`SELECT count(*) n FROM learning_practice_slots`),
        tombstones: count(
          sql`SELECT (SELECT count(*) FROM material_deletions) + (SELECT count(*) FROM note_deletions) + (SELECT count(*) FROM page_deletions) n`
        ),
        historyPrunes: count(sql`SELECT count(*) n FROM material_history_prunes`),
        prunedVersions: count(sql`SELECT count(*) n FROM material_history_members`)
      } satisfies typeof backupScopeSchema.Type;
    }
  };
}
