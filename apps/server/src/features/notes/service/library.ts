/** @file Owns library within this feature. */

import type { NoteId } from '@study/contracts';
import { StudyError } from '@study/contracts';
import type {
  createNoteInputSchema,
  createUntitledNoteInputSchema,
  notePageInputSchema,
  noteWorkInputSchema,
  renameNoteInputSchema,
  countNotesInputSchema
} from '@study/contracts';
import { text } from '@study/localization';
import { atomic } from '@study/server';
import type { Transaction } from '@study/server';

import { ConversationStore, NoteStore } from '#server/features/notes/store/index';
import { Settings } from '#server/features/settings/index';
import { Workflows } from '#server/features/workflows/index';

import { requireAvailableNote } from './availability.ts';
import { saveBodyInTransaction } from './body.ts';
import { ensureNote, notebookNote } from './ensure-note.ts';
import { scheduleAutomaticTitle } from './generation-events.ts';
import { postMessage } from './messages.ts';
import { scheduleAutomaticConversion } from './request-targets.ts';

/** Notes created by name carry a user title that automatic titling never replaces. */
export const createNoteInTransaction = (
  tx: Transaction,
  input: typeof createNoteInputSchema.Type
) => tx.store(NoteStore).createNote({ ...input, titleSource: 'user' });

export const noteLibraryOperations = {
  noteMode: atomic((tx, id: NoteId) => tx.store(ConversationStore).noteMode(id)),
  createUntitledNote: atomic((tx, input: typeof createUntitledNoteInputSchema.Type) => {
    const language = Settings.appLanguage(tx);
    const preferences = Settings.workspacePreferencesInTransaction(tx);

    const note = tx.store(NoteStore).createNote({
      project: input.project,
      title: text(language, 'NewNote'),
      titleSource: 'provisional'
    });

    if (input.initialMessage) {
      const { notebookBody, sourceIds, text } = input.initialMessage;

      if (notebookBody) {
        if (!text.trim() || sourceIds?.length)
          throw new StudyError('invalid_input', 'An initial notebook body requires text only');

        saveBodyInTransaction(tx, { noteId: note.id, text, expectedVersionId: null });
      } else {
        const message = postMessage(tx, {
          noteId: note.id,
          text,
          sourceIds,
          requestReply: false
        });

        if (preferences.textConversionMode === 'automatic')
          scheduleAutomaticConversion(tx, message, preferences.textConversionStrategy);
      }

      if (preferences.autoTitleNotes) scheduleAutomaticTitle(tx, note.id);
    }

    return note;
  }),
  ensureNote,
  notebookNote,
  renameNote: atomic((tx, input: typeof renameNoteInputSchema.Type) =>
    tx.store(NoteStore).renameNote(input)
  ),
  noteWork: atomic((tx, input: typeof noteWorkInputSchema.Type) => {
    requireAvailableNote(tx, input.noteId);

    const store = tx.store(NoteStore);
    const rows = store.noteWorkItems(input);
    const items = rows.map(({ executionId, createdAtMs: _, ...item }) => ({
      ...item,
      execution: Workflows.executionInTransaction(tx, executionId)
    }));
    const last = items.at(-1)?.execution;
    const cursor = last ? { id: last.id, createdAtMs: last.createdAtMs } : null;
    const more =
      cursor && rows.length === input.limit
        ? store.noteWorkItems({ ...input, before: cursor, limit: 1 })
        : [];

    return { items, next: more.length ? cursor : null };
  }),
  noteSummaries: atomic((tx, _input: Record<string, never>) => tx.store(NoteStore).noteSummary()),
  count: atomic((tx, input: typeof countNotesInputSchema.Type) => tx.store(NoteStore).count(input)),
  note: atomic((tx, id: NoteId) => tx.store(NoteStore).note(id)),
  notes: atomic((tx, input: typeof notePageInputSchema.Type) => {
    const store = tx.store(NoteStore);
    const items = store.notes(input);

    const last = items.at(-1);

    const more =
      last && items.length === input.limit
        ? store.notes({
            project: input.project,
            limit: 1,
            before: { updatedAt: last.updatedAt, id: last.id }
          })
        : [];

    return {
      items,
      next: more.length && last ? { updatedAt: last.updatedAt, id: last.id } : null
    };
  }),
  createNote: atomic(createNoteInTransaction)
};
