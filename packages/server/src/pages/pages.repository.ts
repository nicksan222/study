import { Injectable } from '@nestjs/common';
import * as c from '@study/server/api';

import { Clock } from '#core/clock/clock.service';
import type { Transaction } from '#core/database/database.service';
import * as s from '#core/database/index';
import { and, eq, sql } from '#core/database/index';
import { parseStored } from '#core/workflows/schema-json.service';

import type { NoteId, PageId } from '../api/ids.ts';
import { pageReads } from './content/page-content.repository.ts';
import type { StoreContext } from './content/page-content.repository.types.ts';
import { pageEditing, pageGeneration } from './content/page-editing.repository.ts';
import * as featureErrors from './errors.ts';
import { pageHistory } from './retirement/page-history.repository.ts';
import { pageProposals } from './transforms/page-proposals.repository.ts';
import { transformSnapshot } from './transforms/page-transforms.repository.ts';

// Note membership and backup

function pageMembership(ctx: StoreContext) {
  const orm = ctx.orm;
  const reads = pageReads(ctx);

  async function assertInNote({ id, noteId }: { id: PageId; noteId?: NoteId }) {
    if (
      noteId !== undefined &&
      !(await orm
        .select({ id: s.note_pages.page_id })
        .from(s.note_pages)
        .where(
          and(
            eq(s.note_pages.page_id, id),
            eq(s.note_pages.note_id, noteId),
            sql`${s.note_pages.archived_at} IS NULL`
          )
        )
        .get())
    )
      throw featureErrors.pageOutsideNote();
  }

  async function archiveNote(v: { pageId: PageId; noteId: NoteId; archivedAt: bigint | null }) {
    const changed = await orm
      .update(s.note_pages)
      .set({ archived_at: v.archivedAt })
      .where(
        and(
          eq(s.note_pages.page_id, v.pageId),
          eq(s.note_pages.note_id, v.noteId),
          sql`NOT EXISTS(SELECT 1 FROM page_deletions d WHERE d.page_id=${s.note_pages.page_id})`
        )
      )
      .returning({ id: s.note_pages.page_id })
      .get();

    if (!changed) throw featureErrors.noteItemUnavailable();
  }

  function assertAnnotationRecord(row: typeof s.page_annotation_revisions.$inferSelect) {
    const item = parseStored(c.annotationSchema, row.payload);

    if (
      item.id !== row.annotation_id ||
      item.revision !== row.revision ||
      item.target.pageId !== row.page_id ||
      item.target.range.versionId !== row.version_id ||
      item.target.range.snapshotId !== row.snapshot_id
    )
      throw featureErrors.invalidInput('Backup annotation identity is inconsistent');
  }

  async function validateBackup() {
    if (
      await orm.get(
        sql`SELECT 1 FROM note_context_pages c JOIN page_retirements r ON r.version_id=c.version_id LIMIT 1`
      )
    )
      throw featureErrors.invalidInput('Captured authored input has been retired');

    for (const row of await orm.select().from(s.page_transform_requests).all())
      transformSnapshot(row);

    for (const row of await orm.select().from(s.page_versions).all())
      if (
        !(await orm
          .select()
          .from(s.page_retirements)
          .where(eq(s.page_retirements.version_id, row.id))
          .get())
      )
        await reads.version(row.id);

    for (const row of await orm.select().from(s.page_annotation_revisions).all())
      assertAnnotationRecord(row);

    for (const row of await orm.select().from(s.page_citation_assessments).all())
      parseStored(c.assessmentSchema, row.payload);

    return true;
  }

  return { assertInNote, archiveNote, validateBackup };
}

function pageStore(ctx: StoreContext) {
  return {
    ...pageReads(ctx),
    ...pageEditing(ctx),
    ...pageHistory(ctx),
    ...pageGeneration(ctx),
    ...pageProposals(ctx),
    ...pageMembership(ctx)
  };
}

/** Drizzle access for authored pages, their versions, provenance, proposals and generation requests. */
@Injectable()
export class PagesRepository {
  constructor(private readonly clock: Clock) {}

  on(tx: Transaction) {
    return pageStore({ orm: tx.orm, now: () => this.clock.unixSeconds() });
  }
}
