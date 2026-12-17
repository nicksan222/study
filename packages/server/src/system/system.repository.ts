import { Injectable } from '@nestjs/common';
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import type { Transaction } from '#core/database/database.service';
import { projects } from '#core/database/index';

import type { BackupScope } from './entities/backup.entity.ts';

@Injectable()
export class SystemRepository {
  async ping(tx: Transaction): Promise<void> {
    await tx.select().from(projects).limit(1).all();
  }

  async backupScope(tx: Transaction): Promise<BackupScope> {
    const count = async (query: SQL) => Number((await tx.get<{ n: bigint }>(query))?.n ?? 0);

    return {
      materials: await count(sql`SELECT count(*) n FROM materials`),
      versions: await count(sql`SELECT count(*) n FROM material_versions`),
      pages: await count(sql`SELECT count(*) n FROM pages`),
      pageVersions: await count(sql`SELECT count(*) n FROM page_versions`),
      extractions: await count(sql`SELECT count(*) n FROM source_extraction_revisions`),
      pageRetirements: await count(sql`SELECT count(*) n FROM page_retirements`),
      sources: await count(sql`SELECT count(*) n FROM sources`),
      collections: await count(sql`SELECT count(*) n FROM projects`),
      notes: await count(sql`SELECT count(*) n FROM notes`),
      annotations: await count(sql`SELECT count(*) n FROM page_annotations`),
      quizAttempts: await count(sql`SELECT count(*) n FROM material_quiz_attempts`),
      cardReviews: await count(sql`SELECT count(*) n FROM material_card_reviews`),
      practiceSlots: await count(sql`SELECT count(*) n FROM learning_practice_slots`),
      tombstones: await count(
        sql`SELECT (SELECT count(*) FROM material_deletions) + (SELECT count(*) FROM note_deletions) + (SELECT count(*) FROM page_deletions) n`
      ),
      historyPrunes: await count(sql`SELECT count(*) n FROM material_history_prunes`),
      prunedVersions: await count(sql`SELECT count(*) n FROM material_history_members`)
    };
  }
}
