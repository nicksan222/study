/** @file Reads, edits, generates, proposes and retires authored Pages and their versions. */

import type * as e from '@study/contracts';
import type * as r from '@study/contracts';
import type { PageVersionId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { and, eq, note_pages, sql } from '@study/db';
import type { StoreResources } from '@study/server';

import { makePageEditing } from './editing.ts';
import { makePageGeneration } from './generation.ts';
import { makePageHistory } from './history-operations.ts';
import { makePageProposals } from './proposal-operations.ts';
import { makePageReads } from './reads.ts';

/** Page row access over one transaction. */
export function makePageRows(resources: StoreResources) {
  const { db } = resources;
  const reads = makePageReads(resources);
  const editing = makePageEditing(resources);
  const history = makePageHistory(resources);
  const generation = makePageGeneration(resources);
  const proposals = makePageProposals(resources);

  return {
    count: reads.count,
    pages: reads.pages,
    versions: reads.versions,

    /** The page; with `noteId`, `not_found` unless the note actively holds it. */
    page({ id, noteId }: typeof r.pageKeySchema.Type) {
      if (
        noteId !== undefined &&
        !db.orm.query.note_pages
          .findFirst({
            columns: { page_id: true },
            where: { page_id: id, note_id: noteId, archived_at: { isNull: true } }
          })
          .sync()
      )
        throw new StudyError('not_found', 'Page is not in this note');

      return reads.page(id);
    },

    version: (id: PageVersionId) => reads.version(id),

    previewHistory: ({ pageId, keepLatest, versionId }: typeof r.historySchema.Type) =>
      history.preview(pageId, keepLatest, false, versionId),

    previewDeletion: ({ id }: typeof r.pageKeySchema.Type) => history.preview(id, 0, true),

    retireHistory: ({ pageId, keepLatest, token, versionId }: typeof r.retireSchema.Type) =>
      history.retire(pageId, keepLatest, token, false, versionId),

    deletePage({ pageId, token }: typeof r.deleteSchema.Type) {
      history.retire(pageId, 0, token, true);
    },

    /** Archive or restore a note's link to a page; deleted pages have no links to change. */
    archiveNote({
      pageId,
      noteId,
      archivedAt
    }: typeof r.linkSchema.Type & { archivedAt: bigint | null }) {
      const changed = db.orm
        .update(note_pages)
        .set({ archived_at: archivedAt })
        .where(
          and(
            eq(note_pages.page_id, pageId),
            eq(note_pages.note_id, noteId),
            sql`NOT EXISTS(SELECT 1 FROM page_deletions d WHERE d.page_id=${note_pages.page_id})`
          )
        )
        .returning({ id: note_pages.page_id })
        .get();

      if (!changed) throw new StudyError('not_found', 'Note item is unavailable');
    },

    updateMetadata: editing.updateMetadata,
    /** The created or replayed page and whether its creation key had already been used. */
    create: (v: typeof e.createSchema.Type) => editing.createResult(v),
    save: editing.save,
    restore: editing.restore,
    copySource: editing.copySource,
    archive: editing.archive,
    attachProject: editing.attachProject,
    detachProject: editing.detachProject,
    attach: editing.attach,
    detach: editing.detach,

    createGenerated: generation.createGenerated,
    publishGenerated: generation.publishGenerated,

    proposal: proposals.proposal,
    proposeGenerated: proposals.proposeGenerated,
    applyProposal: proposals.applyProposal,
    keepProposal: proposals.keepProposal,
    findProposalReceipt: proposals.findProposalReceipt
  };
}
