import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
import {
  and,
  asc,
  assistant_chat_starts,
  assistant_memory,
  assistant_tool_receipts,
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
} from '#core/database/index';
import type { SQL } from '#core/database/index';

import type { MessageId, NoteId } from '../../api/ids.ts';
import type { JsonValue } from '../../api/json.ts';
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
  latestChat(tx: Transaction): NoteId | null {
    return (
      tx.orm
        .select({ id: notes.id })
        .from(notes)
        .where(and(eq(notes.mode, NoteMode.Assistant), isNull(notes.assistant_for_note_id)))
        .orderBy(desc(notes.id))
        .get()?.id ?? null
    );
  }

  bindScope(tx: Transaction, chat: NoteId, scope: NoteId): void {
    tx.orm.update(notes).set({ assistant_for_note_id: scope }).where(eq(notes.id, chat)).run();
  }

  chatStart(tx: Transaction, key: string): NoteId | null {
    return (
      tx.orm
        .select({ id: assistant_chat_starts.note_id })
        .from(assistant_chat_starts)
        .where(eq(assistant_chat_starts.key, key))
        .get()?.id ?? null
    );
  }

  retainChatStart(tx: Transaction, key: string, noteId: NoteId): void {
    tx.orm.insert(assistant_chat_starts).values({ key, note_id: noteId }).run();
  }

  chats(tx: Transaction, { limit, before }: AssistantChatsInput): NoteId[] {
    return tx.orm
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
  }

  /** The latest complete, visible answer of a chat. */
  latestAnswer(tx: Transaction, noteId: NoteId): string | null {
    return (
      tx.orm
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
        .get()?.text ?? null
    );
  }

  latestMessage(tx: Transaction, noteId: NoteId): MessageId | null {
    return (
      tx.orm
        .select({ id: messages.id })
        .from(messages)
        .where(eq(messages.note_id, noteId))
        .orderBy(desc(messages.id))
        .limit(1)
        .get()?.id ?? null
    );
  }

  /** Memory matching `where`, and the condition and size of complete turns it does not cover. */
  unsummarized(tx: Transaction, noteId: NoteId, where?: SQL, through?: SQL) {
    const stored = tx.orm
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
    const count = tx.orm
      .select({ characters: sql<number>`coalesce(sum(length(${message_versions.text})), 0)` })
      .from(messages)
      .innerJoin(message_versions, eq(messages.active_version_id, message_versions.id))
      .where(condition)
      .get();

    return { memory, characters: Number(count?.characters ?? 0), condition };
  }

  /** The oldest unsummarized complete turns before `throughMessageId`, bounded for one call. */
  compaction(tx: Transaction, noteId: NoteId, throughMessageId: MessageId) {
    const { memory, characters, condition } = this.unsummarized(
      tx,
      noteId,
      lt(assistant_memory.through_message_id, throughMessageId),
      lte(messages.id, throughMessageId)
    );
    const rows = tx.orm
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

  saveMemory(tx: Transaction, input: AssistantMemory): void {
    const boundary = tx.orm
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

    tx.orm
      .insert(assistant_memory)
      .values(values)
      .onConflictDoUpdate({
        target: assistant_memory.note_id,
        set: values,
        setWhere: sql`${assistant_memory.through_message_id} <= ${input.throughMessageId}`
      })
      .run();
  }

  retainIntent(tx: Transaction, input: AssistantToolIntent): StoredReceipt {
    tx.orm
      .insert(assistant_tool_receipts)
      .values({
        version_id: input.versionId,
        name: input.name,
        ordinal: input.ordinal,
        input: JSON.stringify(input.input)
      })
      .onConflictDoNothing()
      .run();

    const row = tx.orm.select().from(assistant_tool_receipts).where(this.key(input)).get();

    if (!row) throw featureErrors.internalFailure('Tool intent was not retained');

    return row.result === null
      ? { input: decodeJson(row.input) }
      : { input: decodeJson(row.input), result: decodeJson(row.result) };
  }

  complete(tx: Transaction, input: AssistantToolResult): JsonValue {
    const row = tx.orm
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
