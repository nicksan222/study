/** @file Persists Assistant chat identities, history pagination and compacted memory. */

import type {
  assistantChatStartSchema,
  assistantChatsInputSchema,
  assistantCompactionInputSchema,
  assistantMemorySchema,
  NoteId
} from '@study/contracts';
import { assistantContextBudget, NoteMode, StudyError } from '@study/contracts';
import type { SQL } from '@study/db';
import {
  and,
  asc,
  assistant_chat_starts,
  assistant_memory,
  desc,
  eq,
  gt,
  isNull,
  lt,
  lte,
  message_versions,
  messages,
  notes,
  sql
} from '@study/db';
import type { StoreResources } from '@study/server';

type AssistantMemory = typeof assistantMemorySchema.Type;

/** Assistant chat history, starts and compacted memory over one transaction. */
export function makeAssistantStateRows({ db }: StoreResources) {
  /** Unsummarized memory after `where`, and the characters of complete turns it does not cover. */
  function unsummarized(noteId: NoteId, where: SQL | undefined, through?: SQL) {
    const stored = db.orm
      .select()
      .from(assistant_memory)
      .where(and(eq(assistant_memory.note_id, noteId), where))
      .get();
    const memory: AssistantMemory | null = stored
      ? {
          noteId,
          throughMessageId: stored.through_message_id,
          summary: stored.summary,
          updatedAtMs: stored.updated_at_ms
        }
      : null;
    const condition = and(
      eq(messages.note_id, noteId),
      eq(message_versions.status, 'complete'),
      through,
      memory ? gt(messages.id, memory.throughMessageId) : undefined
    );
    const count = db.orm
      .select({ characters: sql<number>`coalesce(sum(length(${message_versions.text})),0)` })
      .from(messages)
      .innerJoin(message_versions, eq(messages.active_version_id, message_versions.id))
      .where(condition)
      .get();

    return { memory, characters: Number(count?.characters ?? 0), condition };
  }

  return {
    findAssistantChatStart({ key }: typeof assistantChatStartSchema.Type) {
      return db.orm.query.assistant_chat_starts
        .findFirst({ columns: { note_id: true }, where: { key } })
        .sync()?.note_id;
    },

    assistantChats({ limit, before }: typeof assistantChatsInputSchema.Type) {
      return db.orm
        .select({ id: notes.id })
        .from(notes)
        .where(
          and(
            eq(notes.mode, NoteMode.Assistant),
            isNull(notes.assistant_for_note_id),
            before === undefined ? undefined : lt(notes.id, before)
          )
        )
        .orderBy(desc(notes.id))
        .limit(limit)
        .all()
        .map((row) => row.id);
    },

    assistantChatPreview(noteId: NoteId) {
      return db.orm
        .select({ text: message_versions.text })
        .from(messages)
        .innerJoin(message_versions, eq(messages.active_version_id, message_versions.id))
        .where(
          and(
            eq(messages.note_id, noteId),
            eq(messages.role, 'assistant'),
            isNull(messages.archived_at),
            eq(message_versions.status, 'complete')
          )
        )
        .orderBy(desc(messages.id))
        .limit(1)
        .get()?.text;
    },

    assistantState(noteId: NoteId) {
      const note = db.orm.query.notes
        .findFirst({ columns: { mode: true }, where: { id: noteId } })
        .sync();

      if (note?.mode !== NoteMode.Assistant)
        throw new StudyError('invalid_input', 'Assistant chat required');

      const { memory, characters } = unsummarized(noteId, undefined);

      return { memory, characters };
    },

    /** Read unsummarized messages from SQLite, including turns outside the bounded reply snapshot. */
    assistantCompaction({ noteId, throughMessageId }: typeof assistantCompactionInputSchema.Type) {
      const { memory, characters, condition } = unsummarized(
        noteId,
        lt(assistant_memory.through_message_id, throughMessageId),
        lte(messages.id, throughMessageId)
      );
      const rows = db.orm
        .select({ messageId: messages.id, role: messages.role, text: message_versions.text })
        .from(messages)
        .innerJoin(message_versions, eq(messages.active_version_id, message_versions.id))
        .where(condition)
        .orderBy(asc(messages.id))
        .limit(1000)
        .all();
      const prefix: typeof rows = [];
      let size = 0;

      for (const row of rows) {
        if (
          row.messageId === throughMessageId ||
          (prefix.length > 0 && size + row.text.length > 120000)
        )
          break;

        prefix.push(row);
        size += row.text.length;
      }

      return { memory, characters, messages: prefix };
    },

    retainChatStart({ key, noteId }: typeof assistantChatStartSchema.Type & { noteId: NoteId }) {
      db.orm.insert(assistant_chat_starts).values({ key, note_id: noteId }).run();
    },

    saveMemory(input: AssistantMemory): AssistantMemory {
      if (input.summary.length < 1 || input.summary.length > assistantContextBudget.summary)
        throw new StudyError('invalid_input', 'Memory summary length is out of range');

      const message = db.orm
        .select({ id: messages.id })
        .from(messages)
        .where(and(eq(messages.id, input.throughMessageId), eq(messages.note_id, input.noteId)))
        .get();

      if (!message) throw new StudyError('invalid_input', 'Memory boundary is outside the note');

      const values = {
        note_id: input.noteId,
        through_message_id: input.throughMessageId,
        summary: input.summary,
        updated_at_ms: input.updatedAtMs
      };

      db.orm
        .insert(assistant_memory)
        .values(values)
        .onConflictDoUpdate({
          target: assistant_memory.note_id,
          set: values,
          setWhere: sql`${assistant_memory.through_message_id} <= ${input.throughMessageId}`
        })
        .run();

      return {
        noteId: input.noteId,
        throughMessageId: input.throughMessageId,
        summary: input.summary,
        updatedAtMs: input.updatedAtMs
      };
    }
  };
}
