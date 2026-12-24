import { Injectable } from '@nestjs/common';
import { and, asc, desc, eq, gt, isNull, lt, lte, notExists, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';

import type { MessageId, NoteId } from '#api/ids';
import type { JsonValue } from '#api/json';
import type { Transaction } from '#core/database';
import {
  assistant_chat_starts,
  assistant_memory,
  assistant_tool_receipts,
  message_versions,
  messages,
  notes
} from '#schema';

import type { AssistantChatsInput } from '../dto/assistant-chats.dto.ts';
import type {
  AssistantToolIntent,
  AssistantToolKey,
  AssistantToolResult
} from '../dto/assistant-inputs.dto.ts';
import type { AssistantMemory, AssistantMemoryMessage } from '../entities/assistant.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import * as featureErrors from '../errors.ts';
import type { StoredReceipt } from './note-assistant.types.ts';
import { decodeJson } from './support/assistant-json.ts';

/** Turns read at once when choosing the prefix to compact. */
const compactionRows = 1000;

/** Characters of earlier turns one compaction call may summarize. */
const compactionCharacters = 120000;

/** Assistant chat identities, compacted memory and durable tool receipts. */
@Injectable()
export class NoteAssistantRepository {
  async latestChat(tx: Transaction): Promise<NoteId | null> {
    return (
      (
        await tx
          .select({ id: notes.id })
          .from(notes)
          .where(and(eq(notes.mode, NoteMode.Assistant), isNull(notes.assistant_for_note_id)))
          .orderBy(desc(notes.id))
          .get()
      )?.id ?? null
    );
  }

  async bindScope(tx: Transaction, chat: NoteId, scope: NoteId): Promise<void> {
    await tx.update(notes).set({ assistant_for_note_id: scope }).where(eq(notes.id, chat)).run();
  }

  /** Sets a provisional title on a chat that has no messages and no other title. */
  async nameUnusedChat(tx: Transaction, id: NoteId, title: string): Promise<void> {
    await tx
      .update(notes)
      .set({ title })
      .where(
        and(
          eq(notes.id, id),
          eq(notes.title_source, 'provisional'),
          notExists(
            tx.select({ id: messages.id }).from(messages).where(eq(messages.note_id, notes.id))
          )
        )
      )
      .run();
  }

  async chatStart(tx: Transaction, key: string): Promise<NoteId | null> {
    return (
      (
        await tx
          .select({ id: assistant_chat_starts.note_id })
          .from(assistant_chat_starts)
          .where(eq(assistant_chat_starts.key, key))
          .get()
      )?.id ?? null
    );
  }

  async retainChatStart(tx: Transaction, key: string, noteId: NoteId): Promise<void> {
    await tx.insert(assistant_chat_starts).values({ key, note_id: noteId }).run();
  }

  async chats(tx: Transaction, { limit, before }: AssistantChatsInput): Promise<NoteId[]> {
    return (
      await tx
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
    ).map((row) => row.id);
  }

  /** The latest complete, visible answer of a chat. */
  async latestAnswer(tx: Transaction, noteId: NoteId): Promise<string | null> {
    return (
      (
        await tx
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
          .get()
      )?.text ?? null
    );
  }

  async latestMessage(tx: Transaction, noteId: NoteId): Promise<MessageId | null> {
    return (
      (
        await tx
          .select({ id: messages.id })
          .from(messages)
          .where(eq(messages.note_id, noteId))
          .orderBy(desc(messages.id))
          .limit(1)
          .get()
      )?.id ?? null
    );
  }

  /** Memory matching `where`, and the condition and size of complete turns it does not cover. */
  async unsummarized(tx: Transaction, noteId: NoteId, where?: SQL, through?: SQL) {
    const stored = await tx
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
    const count = await tx
      .select({ characters: sql<number>`coalesce(sum(length(${message_versions.text})), 0)` })
      .from(messages)
      .innerJoin(message_versions, eq(messages.active_version_id, message_versions.id))
      .where(condition)
      .get();

    return { memory, characters: Number(count?.characters ?? 0), condition };
  }

  /** The oldest unsummarized complete turns before `throughMessageId`, bounded for one call. */
  async compaction(tx: Transaction, noteId: NoteId, throughMessageId: MessageId) {
    const { memory, characters, condition } = await this.unsummarized(
      tx,
      noteId,
      lt(assistant_memory.through_message_id, throughMessageId),
      lte(messages.id, throughMessageId)
    );
    const rows = await tx
      .select({ messageId: messages.id, role: messages.role, text: message_versions.text })
      .from(messages)
      .innerJoin(message_versions, eq(messages.active_version_id, message_versions.id))
      .where(condition)
      .orderBy(asc(messages.id))
      .limit(compactionRows)
      .all();
    const prefix: AssistantMemoryMessage[] = [];
    let size = 0;

    for (const row of rows) {
      if (
        row.messageId === throughMessageId ||
        (prefix.length > 0 && size + row.text.length > compactionCharacters)
      )
        break;

      prefix.push(row);
      size += row.text.length;
    }

    return { memory, characters, messages: prefix };
  }

  async saveMemory(tx: Transaction, input: AssistantMemory): Promise<void> {
    const boundary = await tx
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.id, input.throughMessageId), eq(messages.note_id, input.noteId)))
      .get();

    if (!boundary) throw featureErrors.invalidInput('Memory boundary is outside the note');

    const values = {
      note_id: input.noteId,
      through_message_id: input.throughMessageId,
      summary: input.summary,
      updated_at_ms: input.updatedAtMs
    };

    await tx
      .insert(assistant_memory)
      .values(values)
      .onConflictDoUpdate({
        target: assistant_memory.note_id,
        set: values,
        setWhere: sql`${assistant_memory.through_message_id} <= ${input.throughMessageId}`
      })
      .run();
  }

  async retainIntent(tx: Transaction, input: AssistantToolIntent): Promise<StoredReceipt> {
    await tx
      .insert(assistant_tool_receipts)
      .values({
        version_id: input.versionId,
        name: input.name,
        ordinal: input.ordinal,
        input: JSON.stringify(input.input)
      })
      .onConflictDoNothing()
      .run();

    const row = await tx.select().from(assistant_tool_receipts).where(this.key(input)).get();

    if (!row) throw featureErrors.internalFailure('Tool intent was not retained');

    return row.result === null
      ? { input: decodeJson(row.input) }
      : { input: decodeJson(row.input), result: decodeJson(row.result) };
  }

  async complete(tx: Transaction, input: AssistantToolResult): Promise<JsonValue> {
    const row = await tx
      .update(assistant_tool_receipts)
      .set({ result: JSON.stringify(input.result) })
      .where(this.key(input))
      .returning()
      .get();

    if (row?.result == null) throw featureErrors.internalFailure('Tool intent is unavailable');

    return decodeJson(row.result);
  }

  private key(input: AssistantToolKey) {
    return and(
      eq(assistant_tool_receipts.version_id, input.versionId),
      eq(assistant_tool_receipts.name, input.name),
      eq(assistant_tool_receipts.ordinal, input.ordinal)
    );
  }
}
