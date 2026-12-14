import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import { projects, sql } from '#core/database/index';
import type { SQL } from '#core/database/index';

import type { BackupScope } from './entities/backup.entity.ts';

@Injectable()
export class SystemRepository {
  ping(tx: Transaction): void {
    tx.orm.select().from(projects).limit(1).all();
  }

  backupScope(tx: Transaction): BackupScope {
    const count = (query: SQL) => Number(tx.orm.get<{ n: bigint }>(query)?.n ?? 0);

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
    };
  }
}
