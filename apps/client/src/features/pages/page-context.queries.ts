import type { NoteId, PageId, PageVersionId } from '@study/server/api';

import { orpc } from '#client/lib/api/index.ts';

/** Pins an exact page version without replacing the note's other selected context. */
export async function attachPageToNote({
  pageId,
  versionId,
  noteId
}: {
  pageId: PageId;
  versionId: PageVersionId;
  noteId: NoteId;
}) {
  await orpc.pages.attach.call({ pageId, noteId });
  const selection = await orpc.notes.noteSelection.call({ noteId });
  const included = selection.targets.some(
    (target) =>
      target.input.kind === 'page' &&
      target.input.versionId === versionId &&
      target.scope.kind === 'document'
  );

  if (!included)
    await orpc.notes.updateNoteSelection.call({
      noteId,
      expectedRevision: selection.revision,
      targets: [
        ...selection.targets,
        { input: { kind: 'page', versionId }, scope: { kind: 'document' } }
      ]
    });
}
