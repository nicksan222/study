/** @file Merges notes and their linked content into a new note. */

import { StudyError } from '@study/contracts';
import type {
  attachInputSchema,
  copyNoteContentSchema,
  mergeNotesInputSchema
} from '@study/contracts';
import { optional, perCall } from '@study/server';
import type { Transaction, Waiting } from '@study/server';
import { Context, Effect, Layer } from 'effect';

import { NoteStore } from '#server/features/notes/store/index';
import { Pages } from '#server/features/pages/index';
import { Recordings } from '#server/features/recordings/index';
import { Sources } from '#server/features/sources/index';

import { requestTitleInTransaction } from './generation-events.ts';

type AttachMaterial = (tx: Transaction, value: typeof attachInputSchema.Type) => void;

const NoteMergeMaterials = Context.Service<AttachMaterial>('study/NoteMergeMaterials');

export const mergeMaterialsLayer = (attach: AttachMaterial) =>
  Layer.succeed(NoteMergeMaterials, attach);

/** Material links come from the runtime's participant layer, read for each call. */
export const mergeDependencies = {
  materialLinks: perCall(Effect.map(optional(NoteMergeMaterials), (attach) => ({ attach })))
};

export function noteMergeOperations(waiting: Waiting<typeof mergeDependencies>) {
  return {
    mergeNotes: waiting(
      async ({ atomic, materialLinks }, input: typeof mergeNotesInputSchema.Type) =>
        atomic((tx) => {
          const store = tx.store(NoteStore);
          const result = store.mergeNotes(input);

          if (result.created) {
            const copying = { noteIds: input.noteIds, targetNoteId: result.id };
            const recordingCopies = Recordings.copyNotesInTransaction(tx, copying);

            store.copyMessages({ ...copying, recordingCopies });
            copyNotebookBody(tx, copying);
            const content = store.noteMergeContent(input.noteIds);

            for (const link of content.pages)
              Pages.attachInTransaction(tx, { noteId: result.id, pageId: link.id });

            for (const link of archivedLinks(content.pages)) {
              Pages.archiveNoteInTransaction(tx, {
                noteId: result.id,
                pageId: link.id,
                archivedAt: link.archivedAt
              });
            }

            for (const link of content.sources)
              Sources.attachInTransaction(tx, { noteId: result.id, sourceId: link.id });

            for (const link of archivedLinks(content.sources)) {
              Sources.archiveNoteInTransaction(tx, {
                noteId: result.id,
                sourceId: link.id,
                archivedAt: link.archivedAt
              });
            }

            for (const materialId of content.materials) {
              if (!materialLinks.attach)
                throw new StudyError('internal', 'Material link participant is unavailable');

              materialLinks.attach(tx, { noteId: result.id, materialId });
            }

            requestTitleInTransaction(tx, result.id);
          }

          return store.note(result.id);
        })
    )
  };
}

function copyNotebookBody(
  tx: Transaction,
  { noteIds, targetNoteId }: typeof copyNoteContentSchema.Type
) {
  const store = tx.store(NoteStore);
  const ids = noteIds.toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const bodies = ids.map((noteId) => store.noteBody({ noteId }));

  if (bodies.every((body) => body.versionId === null)) return;

  store.saveNoteBody({
    noteId: targetNoteId,
    text: bodies
      .map((body) => body.text)
      .filter((text) => text.trim())
      .join('\n\n'),
    expectedVersionId: null
  });
}

function archivedLinks<T extends { id: bigint; archivedAt: bigint | null }>(links: readonly T[]) {
  const active = new Set(links.filter((link) => link.archivedAt === null).map((link) => link.id));

  return links.filter((link) => link.archivedAt !== null && !active.has(link.id));
}
