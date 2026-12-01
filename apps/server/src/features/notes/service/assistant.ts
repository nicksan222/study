/** @file Coordinates Assistant chats, idempotent creation and context usage. */

import { StudyError } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { assistantContextBudget } from '@study/contracts';
import type {
  assistantChatStartSchema,
  assistantChatsInputSchema,
  assistantMemorySchema,
  assistantToolIntentSchema,
  assistantToolResultSchema,
  assistantNoteInputSchema,
  assistantCompactionInputSchema
} from '@study/contracts';
import { NoteMode } from '@study/contracts';
import { atomic, publicationTransaction } from '@study/server';
import type { Transaction } from '@study/server';
import { Option } from 'effect';

import {
  AssistantNoteStore,
  NoteAssistantStore,
  AssistantScopeStore,
  NoteModeStore
} from '#server/features/notes/store/assistant';
import {
  AssistantChatStartStore,
  AssistantChatsStore,
  AssistantCompactionStore,
  AssistantStateStore
} from '#server/features/notes/store/assistant-state';
import { AssistantToolStore } from '#server/features/notes/store/assistant-tools';
import { NoteStore } from '#server/features/notes/store/index';
import { Settings } from '#server/features/settings/index';

import { assistantChatTitle, plainPreview } from './assistant-text.ts';

/** A new chat is named in the app language until its first question names it. */
const newChatTitle = (tx: Transaction) => assistantChatTitle(Settings.appLanguage(tx));

/** The Assistant chat named by `input`, or the default one, created on first use. */
export function assistantNoteInTransaction(
  tx: Transaction,
  input: typeof assistantNoteInputSchema.Type = {}
) {
  if (input.id !== undefined) {
    if (tx.store(NoteModeStore).noteMode(input.id) !== NoteMode.Assistant)
      throw new StudyError('invalid_input', 'Assistant chat required');

    return tx.store(NoteStore).note(input.id);
  }

  const existing = tx.store(AssistantNoteStore).findAssistantNote();

  return Option.isSome(existing)
    ? tx.store(NoteStore).note(existing.value)
    : tx.store(NoteStore).createNote({
        title: newChatTitle(tx),
        titleSource: 'provisional',
        mode: NoteMode.Assistant
      });
}

export function assistantNoteOperations() {
  return {
    assistantNote: atomic(assistantNoteInTransaction),
    noteAssistantScope: atomic((tx, noteId: NoteId) =>
      tx.store(AssistantScopeStore).findAssistantScope(noteId)
    ),
    noteAssistant: atomic((tx, { noteId }: { noteId: NoteId }) => {
      if (tx.store(NoteModeStore).noteMode(noteId) !== NoteMode.Notebook)
        throw new StudyError('invalid_input', 'Notebook note required');

      const existing = tx.store(NoteAssistantStore).findNoteAssistant(noteId);

      if (Option.isSome(existing)) return tx.store(NoteStore).note(existing.value);

      const chat = tx.store(NoteStore).createNote({
        title: newChatTitle(tx),
        titleSource: 'provisional',
        mode: NoteMode.Assistant
      });

      tx.store(NoteAssistantStore).bind({ noteId, chatId: chat.id });

      return chat;
    }),
    retainAssistantTool: (input: typeof assistantToolIntentSchema.Type) =>
      publicationTransaction((tx) => tx.store(AssistantToolStore).intent(input)),
    completeAssistantTool: (input: typeof assistantToolResultSchema.Type) =>
      publicationTransaction((tx) => tx.store(AssistantToolStore).complete(input)),
    assistantCompactionPlan: atomic((tx, input: typeof assistantCompactionInputSchema.Type) =>
      tx.store(AssistantCompactionStore).assistantCompaction(input)
    ),
    newAssistantNote: atomic((tx, input: typeof assistantChatStartSchema.Type) => {
      const prior = tx.store(AssistantChatStartStore).findAssistantChatStart(input);

      if (Option.isSome(prior)) return tx.store(NoteStore).note(prior.value);

      const note = tx.store(NoteStore).createNote({
        title: newChatTitle(tx),
        titleSource: 'provisional',
        mode: NoteMode.Assistant
      });

      tx.store(AssistantChatStartStore).retain({ ...input, noteId: note.id });

      return note;
    }),
    assistantChats: atomic((tx, input: typeof assistantChatsInputSchema.Type) => {
      const ids = tx.store(AssistantChatsStore).assistantChats(input);
      const last = ids.at(-1);
      const more =
        last !== undefined && ids.length === input.limit
          ? tx.store(AssistantChatsStore).assistantChats({ limit: 1, before: last })
          : [];

      return {
        items: ids.map((id) => ({
          ...tx.store(NoteStore).note(id),
          preview: Option.getOrNull(
            Option.map(tx.store(AssistantChatsStore).assistantChatPreview(id), plainPreview)
          )
        })),
        next: more.length ? last! : null
      };
    }),
    assistantMemory: atomic(
      (tx, noteId: NoteId) => tx.store(AssistantStateStore).assistantState(noteId).memory
    ),
    saveAssistantMemory: (input: typeof assistantMemorySchema.Type) =>
      publicationTransaction((tx) => tx.store(AssistantStateStore).saveMemory(input)),
    assistantContext: atomic((tx, { noteId }: { noteId: NoteId }) => {
      const { memory, characters } = tx.store(AssistantStateStore).assistantState(noteId);

      return {
        estimatedTokens: Math.ceil(
          (characters + (memory?.summary.length ?? 0) + assistantContextBudget.reserve) / 4
        ),
        maxTokens: assistantContextBudget.characters / 4,
        autoCompact: true as const,
        lastCompactedAtMs: memory?.updatedAtMs ?? null
      };
    })
  };
}
