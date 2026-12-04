/** @file Reads and writes the sources attached to a note. */

import type { NoteId, noteSourcesInputSchema, sourceLinkSchema } from '@study/contracts';
import { StudyError } from '@study/contracts';
import { and, asc, eq, gt, isNull, sql } from '@study/db';
import * as s from '@study/db';
import type { StoreResources } from '@study/server';

type SourceLink = typeof sourceLinkSchema.Type;

/** Note source access over one transaction. */
export function makeNoteSourceRows({ db }: StoreResources) {
  function assertNote(noteId: NoteId) {
    if (
      !db.orm.query.notes.findFirst({ columns: { id: true }, where: { id: noteId } }).sync() ||
      db.orm.query.note_deletions
        .findFirst({ columns: { note_id: true }, where: { note_id: noteId } })
        .sync()
    )
      throw new StudyError('not_found', 'Note is unavailable');
  }

  return {
    /** The attached, unarchived source of an available note, or `not_found`. */
    noteSource({ noteId, sourceId }: SourceLink) {
      assertNote(noteId);
      const row = db.orm.query.note_sources
        .findFirst({
          columns: { source_id: true },
          where: { note_id: noteId, source_id: sourceId, archived_at: { isNull: true } }
        })
        .sync();

      if (!row) throw new StudyError('not_found', 'noteSource not found');

      return row.source_id;
    },

    /** One page of the note's unarchived sources in attachment order. */
    noteSources({ noteId, limit, afterPosition }: typeof noteSourcesInputSchema.Type) {
      assertNote(noteId);

      return db.orm
        .select({
          id: s.sources.id,
          name: s.sources.name,
          kind: s.sources.kind,
          revision: s.source_processing.revision,
          snapshotId: s.source_processing.document_id,
          position: s.note_sources.position,
          requestId: s.source_processing.request_id,
          publishedRequestId: s.source_processing.published_request_id
        })
        .from(s.note_sources)
        .innerJoin(s.sources, eq(s.sources.id, s.note_sources.source_id))
        .innerJoin(s.source_processing, eq(s.source_processing.source_id, s.sources.id))
        .where(
          and(
            eq(s.note_sources.note_id, noteId),
            isNull(s.note_sources.archived_at),
            afterPosition === undefined ? undefined : gt(s.note_sources.position, afterPosition)
          )
        )
        .orderBy(asc(s.note_sources.position))
        .limit(limit)
        .all()
        .map(({ publishedRequestId, requestId, ...row }) => ({
          ...row,
          snapshotId: publishedRequestId === requestId ? row.snapshotId : null,
          pending: requestId !== publishedRequestId
        }));
    },

    archiveNote({ noteId, sourceId, archivedAt }: SourceLink & { archivedAt: bigint | null }) {
      const changed = db.orm
        .update(s.note_sources)
        .set({ archived_at: archivedAt })
        .where(and(eq(s.note_sources.source_id, sourceId), eq(s.note_sources.note_id, noteId)))
        .returning({ id: s.note_sources.source_id })
        .get();

      if (!changed) throw new StudyError('not_found', 'Note item is unavailable');
    },

    /** Appends the source to the note and to every project that holds the note. */
    attachSource({ noteId, sourceId }: SourceLink) {
      assertNote(noteId);
      const last = db.orm.query.note_sources
        .findFirst({ where: { note_id: noteId }, orderBy: { position: 'desc' } })
        .sync();

      db.orm
        .insert(s.note_sources)
        .values({ note_id: noteId, source_id: sourceId, position: (last?.position ?? -1n) + 1n })
        .onConflictDoNothing()
        .run();

      db.orm
        .insert(s.project_sources)
        .select(
          db.orm
            .select({
              project_id: s.project_notes.project_id,
              source_id: sql<typeof s.sources.$inferSelect.id>`${sourceId}`.as('source_id')
            })
            .from(s.project_notes)
            .where(eq(s.project_notes.note_id, noteId))
        )
        .onConflictDoNothing()
        .run();
    }
  };
}
