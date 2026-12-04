/** @file Coordinates Assistant chats, idempotent creation and context usage. */

import { StudyError } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { assistantContextBudget } from '@study/contracts';
import type {
  assistantChatStartSchema,
  assistantChatsInputSchema,
  assistantCompactionInputSchema,
  assistantMemorySchema,
  assistantToolIntentSchema,
  assistantToolResultSchema,
  assistantNoteInputSchema
} from '@study/contracts';
import { NoteMode } from '@study/contracts';
import { text } from '@study/localization';
import { atomic, publicationAtomic } from '@study/server';
import type { Transaction } from '@study/server';

import { ConversationStore, NoteStore } from '#server/features/notes/store/index';
import { Settings } from '#server/features/settings/index';

import { plainPreview } from './assistant-text.ts';

const previewOf = (text: string | undefined) => (text === undefined ? null : plainPreview(text));

/** A new chat is named in the app language until its first question names it. */
const createChat = (tx: Transaction) =>
  tx.store(NoteStore).createNote({
    title: text(Settings.appLanguage(tx), 'AssistantNewChat'),
    titleSource: 'provisional',
    mode: NoteMode.Assistant
  });

/** The Assistant chat named by `input`, or the default one, created on first use. */
export function assistantNoteInTransaction(
  tx: Transaction,
  input: typeof assistantNoteInputSchema.Type = {}
) {
  if (input.id !== undefined) {
    if (tx.store(ConversationStore).noteMode(input.id) !== NoteMode.Assistant)
      throw new StudyError('invalid_input', 'Assistant chat required');

    return tx.store(NoteStore).note(input.id);
  }

  const existing = tx.store(ConversationStore).findAssistantNote();

  return existing !== undefined ? tx.store(NoteStore).note(existing) : createChat(tx);
}

export const assistantNoteOperations = {
  assistantNote: atomic(assistantNoteInTransaction),
  noteAssistantScope: atomic((tx, id: NoteId) =>
    tx.store(ConversationStore).findAssistantScope(id)
  ),
  noteAssistant: atomic((tx, { noteId }: { noteId: NoteId }) => {
    if (tx.store(ConversationStore).noteMode(noteId) !== NoteMode.Notebook)
      throw new StudyError('invalid_input', 'Notebook note required');

    const existing = tx.store(ConversationStore).findNoteAssistant(noteId);

    if (existing !== undefined) return tx.store(NoteStore).note(existing);

    const chat = createChat(tx);

    tx.store(ConversationStore).bindAssistant({ noteId, chatId: chat.id });

    return chat;
  }),
  retainAssistantTool: publicationAtomic((tx, input: typeof assistantToolIntentSchema.Type) =>
    tx.store(ConversationStore).retainToolIntent(input)
  ),
  completeAssistantTool: publicationAtomic((tx, input: typeof assistantToolResultSchema.Type) =>
    tx.store(ConversationStore).completeToolIntent(input)
  ),
  assistantCompactionPlan: atomic((tx, input: typeof assistantCompactionInputSchema.Type) =>
    tx.store(ConversationStore).assistantCompaction(input)
  ),
  newAssistantNote: atomic((tx, input: typeof assistantChatStartSchema.Type) => {
    const prior = tx.store(ConversationStore).findAssistantChatStart(input);

    if (prior !== undefined) return tx.store(NoteStore).note(prior);

    const note = createChat(tx);

    tx.store(ConversationStore).retainChatStart({ ...input, noteId: note.id });

    return note;
  }),
  assistantChats: atomic((tx, input: typeof assistantChatsInputSchema.Type) => {
    const ids = tx.store(ConversationStore).assistantChats(input);
    const last = ids.at(-1);
    const more =
      last !== undefined && ids.length === input.limit
        ? tx.store(ConversationStore).assistantChats({ limit: 1, before: last })
        : [];

    return {
      items: ids.map((id) => ({
        ...tx.store(NoteStore).note(id),
        preview: previewOf(tx.store(ConversationStore).assistantChatPreview(id))
      })),
      next: more.length ? last! : null
    };
  }),
  assistantMemory: atomic(
    (tx, noteId: NoteId) => tx.store(ConversationStore).assistantState(noteId).memory
  ),
  saveAssistantMemory: publicationAtomic((tx, input: typeof assistantMemorySchema.Type) =>
    tx.store(ConversationStore).saveMemory(input)
  ),
  assistantContext: atomic((tx, { noteId }: { noteId: NoteId }) => {
    const { memory, characters } = tx.store(ConversationStore).assistantState(noteId);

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
