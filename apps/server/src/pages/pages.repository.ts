import { Injectable } from '@nestjs/common';
import * as c from '@study/contracts';
import { StudyError } from '@study/contracts';
import type { NoteId, PageId } from '@study/contracts';

import { Clock } from '../core/clock/clock.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import * as s from '../core/database/index.ts';
import { and, eq, sql } from '../core/database/index.ts';
import { parseStored } from '../core/workflows/schema-json.service.ts';
import { pageReads } from './page-content.repository.ts';
import type { StoreContext } from './page-content.repository.ts';
import { pageEditing, pageGeneration } from './page-editing.repository.ts';
import { pageHistory } from './page-history.repository.ts';
import { pageProposals } from './page-proposals.repository.ts';
import { transformSnapshot, pageTransforms } from './page-transforms.repository.ts';

// Note membership and backup

function pageMembership(ctx: StoreContext) {
  const orm = ctx.orm;
  const reads = pageReads(ctx);

  function assertInNote({ id, noteId }: { id: PageId; noteId?: NoteId }) {
    if (
      noteId !== undefined &&
      !orm
        .select({ id: s.note_pages.page_id })
        .from(s.note_pages)
        .where(
          and(
            eq(s.note_pages.page_id, id),
            eq(s.note_pages.note_id, noteId),
            sql`${s.note_pages.archived_at} IS NULL`
          )
        )
        .get()
    )
      throw new StudyError('not_found', 'Page is not in this note');
  }

  function archiveNote(v: { pageId: PageId; noteId: NoteId; archivedAt: bigint | null }) {
    const changed = orm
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

    if (!changed) throw new StudyError('not_found', 'Note item is unavailable');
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
      throw new StudyError('invalid_input', 'Backup annotation identity is inconsistent');
  }

  function validateBackup() {
    if (
      orm.get(
        sql`SELECT 1 FROM note_context_pages c JOIN page_retirements r ON r.version_id=c.version_id LIMIT 1`
      )
    )
      throw new StudyError('invalid_input', 'Captured authored input has been retired');

    for (const row of orm.select().from(s.page_transform_requests).all()) transformSnapshot(row);

    for (const row of orm.select().from(s.page_versions).all())
      if (
        !orm
          .select()
          .from(s.page_retirements)
          .where(eq(s.page_retirements.version_id, row.id))
          .get()
      )
        reads.version(row.id);

    for (const row of orm.select().from(s.page_annotation_revisions).all())
      assertAnnotationRecord(row);

    for (const row of orm.select().from(s.page_citation_assessments).all())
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
    ...pageTransforms(ctx),
    ...pageMembership(ctx)
  };
}

export type PageStore = ReturnType<typeof pageStore>;

/** Drizzle access for authored pages, their versions, provenance, proposals and generation requests. */
@Injectable()
export class PagesRepository {
  constructor(private readonly clock: Clock) {}

  on(tx: Transaction): PageStore {
    return pageStore({ orm: tx.orm, now: () => this.clock.unixSeconds() });
  }
}
