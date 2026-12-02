/** @file Persists Assistant chat identities, history pagination and compacted memory. */

import { StudyError } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { noteIdSchema } from '@study/contracts';
import {
  assistantChatStartSchema,
  assistantChatsInputSchema,
  assistantCompactionInputSchema,
  assistantCompactionPlanSchema,
  assistantMemorySchema
} from '@study/contracts';
import { NoteMode } from '@study/contracts';
import { and, asc, desc, eq, gt, lt, lte, sql, isNull } from '@study/db';
import type { SQL } from '@study/db';
import {
  assistant_chat_starts,
  assistant_memory,
  messages,
  message_versions,
  notes
} from '@study/db';
import { defineStore, storeQuery, storeMutation } from '@study/server';
import { Option, Schema } from 'effect';

const assistantStateSchema = Schema.Struct({
  memory: Schema.NullOr(assistantMemorySchema),
  characters: Schema.Int
});

export const AssistantStateStore = defineStore({
  name: 'study/AssistantStateStore',
  entity: { singular: 'assistantState', plural: 'assistantStates' },
  make: ({ db }) => {
    /** Unsummarized memory after `where`, and the characters of complete turns it does not cover. */
    function unsummarized(noteId: NoteId, where: SQL | undefined, through?: SQL) {
      const stored = db.orm
        .select()
        .from(assistant_memory)
        .where(and(eq(assistant_memory.note_id, noteId), where))
        .get();
      const memory = stored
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
      queries: {
        findAssistantChatStart: storeQuery({
          role: 'optional',
          input: assistantChatStartSchema,
          output: Schema.Option(noteIdSchema),
          run: ({ key }) =>
            Option.fromNullishOr(
              db.orm
                .select()
                .from(assistant_chat_starts)
                .where(eq(assistant_chat_starts.key, key))
                .get()?.note_id
            )
        }),
        assistantChats: storeQuery({
          role: 'collection',
          input: assistantChatsInputSchema,
          output: Schema.Array(noteIdSchema),
          run: ({ limit, before }) =>
            db.orm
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
              .map((row) => row.id)
        }),
        assistantChatPreview: storeQuery({
          role: 'optional',
          input: noteIdSchema,
          output: Schema.Option(Schema.String),
          run: (noteId) =>
            Option.fromNullishOr(
              db.orm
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
                .get()?.text
            )
        }),
        assistantState: storeQuery({
          role: 'required',
          input: noteIdSchema,
          output: assistantStateSchema,
          run: (noteId) => {
            const note = db.orm.select().from(notes).where(eq(notes.id, noteId)).get();

            if (note?.mode !== NoteMode.Assistant)
              throw new StudyError('invalid_input', 'Assistant chat required');

            const { memory, characters } = unsummarized(noteId, undefined);

            return { memory, characters };
          }
        }),
        /** Read unsummarized messages from SQLite, including turns outside the bounded reply snapshot. */
        assistantCompaction: storeQuery({
          role: 'required',
          input: assistantCompactionInputSchema,
          output: assistantCompactionPlanSchema,
          run: ({ noteId, throughMessageId }) => {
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
          }
        })
      },
      mutations: {
        retainChatStart: storeMutation({
          changes: ['notes'],
          input: Schema.Struct({ ...assistantChatStartSchema.fields, noteId: noteIdSchema }),
          output: Schema.Void,
          run: ({ key, noteId }) => {
            db.orm.insert(assistant_chat_starts).values({ key, note_id: noteId }).run();
          }
        }),
        saveMemory: storeMutation({
          changes: ['notes'],
          input: assistantMemorySchema,
          output: assistantMemorySchema,
          run: (input) => {
            const message = db.orm
              .select()
              .from(messages)
              .where(
                and(eq(messages.id, input.throughMessageId), eq(messages.note_id, input.noteId))
              )
              .get();

            if (!message)
              throw new StudyError('invalid_input', 'Memory boundary is outside the note');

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

            return input;
          }
        })
      }
    };
  }
});
