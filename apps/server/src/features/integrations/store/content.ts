/** @file Reads individual staged notes and their referenced original file snapshots. */

import { StudyError, integrationNoteSchema } from '@study/contracts';
import type { SourceId, integrationImportIdSchema } from '@study/contracts';
import { and, eq, integration_import_files } from '@study/db';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

type ImportId = typeof integrationImportIdSchema.Type;

const noteJson = Schema.fromJsonString(integrationNoteSchema);

/** Staged import content row access over one transaction. */
export function makeContentRows({ db }: StoreResources) {
  function stagedNote({ id, key }: { id: ImportId; key: string }) {
    const row = db.orm.query.integration_import_notes
      .findFirst({ where: { import_id: id, key } })
      .sync();

    if (!row) throw new StudyError('not_found', 'integrationContent not found');

    return { note: Schema.decodeUnknownSync(noteJson)(row.payload), fingerprint: row.fingerprint };
  }

  return {
    stagedNote,

    stagedContent({ id, key }: { id: ImportId; key: string }) {
      const { note, fingerprint } = stagedNote({ id, key });
      const files = db.orm.query.integration_import_files
        .findMany({ where: { import_id: id, path: { in: [note.key, ...note.attachments] } } })
        .sync();

      return {
        note,
        fingerprint,
        files: files.map((file) => ({
          path: file.path,
          content: file.content,
          sourceId: file.source_id
        }))
      };
    },

    retainSource({ id, path, sourceId }: { id: ImportId; path: string; sourceId: SourceId }) {
      db.orm
        .update(integration_import_files)
        .set({ source_id: sourceId })
        .where(
          and(eq(integration_import_files.import_id, id), eq(integration_import_files.path, path))
        )
        .run();
    }
  };
}
