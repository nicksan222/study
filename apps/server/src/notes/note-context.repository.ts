import { Injectable } from '@nestjs/common';
import { NoteMode, notebookBodyCaptureKey, StudyError } from '@study/contracts';
import type {
  MessageId,
  NoteId,
  NoteMessageSnapshot,
  PageId,
  PageVersionId,
  PartId,
  SourceId,
  VersionId,
  ContentSnapshotId
} from '@study/contracts';
import {
  and,
  desc,
  eq,
  isNull,
  lte,
  message_parts,
  message_versions,
  messages,
  note_context_pages,
  note_context_sources,
  note_deletions,
  note_merges,
  note_pages,
  note_retired_intents,
  note_run_contexts,
  note_sources,
  notes,
  or,
  pages,
  sql,
  workflow_retired_correlations
} from '@study/db';

import type { Transaction } from '../core/database/database.service.ts';
import { activeMessageCondition } from './notes.repository.ts';

type ContextRow = typeof note_run_contexts.$inferSelect;

/** Size limit, in characters, of captured message history. */
export const historyLimit = 200_000;

export interface NoteMembership {
  pages: PageId[];
  sources: SourceId[];
  deferredSourceIds: SourceId[];
}

export interface HistoryPolicy {
  pendingAssistant?: 'omit';
  bounded?: boolean;
  authoredOnly?: boolean;
}

/** Captured run context rows, exact input pins and the note history they read. */
@Injectable()
export class NoteContextRepository {
  note(tx: Transaction, id: NoteId) {
    const row = tx.orm.select().from(notes).where(eq(notes.id, id)).get();

    if (!row) throw new StudyError('not_found', 'Note is unavailable');

    return row;
  }

  isDeleted(tx: Transaction, id: NoteId): boolean {
    return (
      tx.orm
        .select({ id: note_deletions.note_id })
        .from(note_deletions)
        .where(eq(note_deletions.note_id, id))
        .get() !== undefined
    );
  }

  byRequest(tx: Transaction, requestId: string): ContextRow | undefined {
    return tx.orm
      .select()
      .from(note_run_contexts)
      .where(eq(note_run_contexts.request_id, requestId))
      .get();
  }

  byIntent(tx: Transaction, noteId: NoteId, intentKey: string): ContextRow | undefined {
    return tx.orm
      .select()
      .from(note_run_contexts)
      .where(
        and(eq(note_run_contexts.note_id, noteId), eq(note_run_contexts.intent_key, intentKey))
      )
      .get();
  }

  intentRetired(tx: Transaction, noteId: NoteId, intentKey: string): boolean {
    return (
      tx.orm
        .select({ key: note_retired_intents.intent_key })
        .from(note_retired_intents)
        .where(
          and(
            eq(note_retired_intents.note_id, noteId),
            eq(note_retired_intents.intent_key, intentKey)
          )
        )
        .get() !== undefined
    );
  }

  requestRetired(tx: Transaction, requestId: string): boolean {
    return (
      tx.orm
        .select({ key: note_retired_intents.intent_key })
        .from(note_retired_intents)
        .where(eq(note_retired_intents.request_id, requestId))
        .get() !== undefined
    );
  }

  /** A generation correlation retired by note or input deletion. */
  generationRetired(tx: Transaction, requestId: string): boolean {
    return (
      tx.orm
        .select({ id: workflow_retired_correlations.correlation_id })
        .from(workflow_retired_correlations)
        .where(
          and(
            eq(workflow_retired_correlations.correlation_id, requestId),
            eq(workflow_retired_correlations.event_type, 'NoteGenerationRequested')
          )
        )
        .get() !== undefined
    );
  }

  insert(
    tx: Transaction,
    values: {
      requestId: string;
      noteId: NoteId;
      intentKey: string;
      intent: string;
      snapshot: string;
    }
  ): void {
    tx.orm
      .insert(note_run_contexts)
      .values({
        request_id: values.requestId,
        note_id: values.noteId,
        intent_key: values.intentKey,
        intent: values.intent,
        snapshot: values.snapshot
      })
      .run();
  }

  pinPage(tx: Transaction, requestId: string, versionId: PageVersionId): void {
    tx.orm
      .insert(note_context_pages)
      .values({ request_id: requestId, version_id: versionId })
      .onConflictDoNothing()
      .run();
  }

  pinSource(
    tx: Transaction,
    requestId: string,
    input: { sourceId: SourceId; revision: bigint; snapshotId: ContentSnapshotId }
  ): void {
    tx.orm
      .insert(note_context_sources)
      .values({
        request_id: requestId,
        source_id: input.sourceId,
        revision: input.revision,
        snapshot_id: input.snapshotId
      })
      .onConflictDoNothing()
      .run();
  }

  versionMatches(tx: Transaction, item: NoteMessageSnapshot): boolean {
    const version = tx.orm
      .select()
      .from(message_versions)
      .where(
        and(
          eq(message_versions.id, item.versionId),
          eq(message_versions.message_id, item.messageId)
        )
      )
      .get();

    return version !== undefined && version.text === item.text && version.status === 'complete';
  }

  activeVersion(tx: Transaction, messageId: MessageId): VersionId | null {
    return (
      tx.orm
        .select({ id: messages.active_version_id })
        .from(messages)
        .where(eq(messages.id, messageId))
        .get()?.id ?? null
    );
  }

  messageCount(tx: Transaction, noteId: NoteId): number {
    return (
      tx.orm
        .select({ count: sql<number>`count(*)`.mapWith(Number) })
        .from(messages)
        .where(eq(messages.note_id, noteId))
        .get()?.count ?? 0
    );
  }

  threadRootMessage(tx: Transaction, part: PartId): MessageId | null {
    return (
      tx.orm
        .select({ id: message_parts.message_id })
        .from(message_parts)
        .where(eq(message_parts.id, part))
        .get()?.id ?? null
    );
  }

  /** Active pages, sources and attachment sources of a note scope. */
  membership(
    tx: Transaction,
    noteId: NoteId,
    scope: { throughMessageId?: MessageId; threadRoot?: PartId }
  ): NoteMembership {
    this.note(tx, noteId);

    return {
      pages: tx.orm
        .select({ id: note_pages.page_id })
        .from(note_pages)
        .innerJoin(pages, eq(pages.id, note_pages.page_id))
        .where(
          and(
            eq(note_pages.note_id, noteId),
            isNull(note_pages.archived_at),
            isNull(pages.archived_at),
            sql`NOT EXISTS(SELECT 1 FROM page_deletions d WHERE d.page_id=${note_pages.page_id})`
          )
        )
        .all()
        .map((row) => row.id),
      deferredSourceIds: tx.orm
        .select({ id: message_parts.source_id })
        .from(message_parts)
        .innerJoin(messages, eq(messages.id, message_parts.message_id))
        .where(
          and(
            eq(messages.note_id, noteId),
            activeMessageCondition(),
            scope.throughMessageId === undefined
              ? undefined
              : lte(messages.id, scope.throughMessageId),
            scope.threadRoot === undefined
              ? isNull(messages.thread_root)
              : or(
                  eq(messages.thread_root, scope.threadRoot),
                  eq(message_parts.id, scope.threadRoot)
                )
          )
        )
        .all()
        .flatMap((row) => (row.id === null ? [] : [row.id])),
      sources: tx.orm
        .select({ id: note_sources.source_id })
        .from(note_sources)
        .where(and(eq(note_sources.note_id, noteId), isNull(note_sources.archived_at)))
        .all()
        .map((row) => row.id)
    };
  }

  private selectedMessages(tx: Transaction) {
    return tx.orm
      .select({ message: messages, version: message_versions })
      .from(messages)
      .leftJoin(
        message_versions,
        and(
          eq(message_versions.id, messages.active_version_id),
          eq(message_versions.message_id, messages.id)
        )
      );
  }

  notebookBody(tx: Transaction, noteId: NoteId): NoteMessageSnapshot | undefined {
    const row = this.selectedMessages(tx)
      .where(and(eq(messages.note_id, noteId), eq(messages.capture_key, notebookBodyCaptureKey)))
      .get();

    if (!row) return undefined;

    if (!row.version || row.version.status !== 'complete')
      throw new StudyError('invalid_input', 'Notebook body version is unavailable');

    return {
      messageId: row.message.id,
      versionId: row.version.id,
      role: row.message.role,
      text: row.version.text
    };
  }

  /** Complete selected versions, newest first trimmed to the history limit, returned oldest first. */
  history(
    tx: Transaction,
    noteId: NoteId,
    through: MessageId | undefined,
    threadRoot: PartId | undefined,
    allowEmpty: boolean,
    policy: HistoryPolicy = {}
  ): NoteMessageSnapshot[] {
    const rows = this.selectedMessages(tx)
      .where(
        and(
          eq(messages.note_id, noteId),
          activeMessageCondition(),
          policy.authoredOnly ? eq(messages.role, 'user') : undefined,
          threadRoot === undefined
            ? isNull(messages.thread_root)
            : eq(messages.thread_root, threadRoot),
          through === undefined ? undefined : lte(messages.id, through)
        )
      )
      .orderBy(desc(messages.id))
      .all()
      .filter(
        ({ message, version }) =>
          !(
            policy.pendingAssistant === 'omit' &&
            message.role === 'assistant' &&
            version?.status === 'pending'
          )
      );
    const mode = tx.orm
      .select({ mode: notes.mode })
      .from(notes)
      .where(eq(notes.id, noteId))
      .get()?.mode;
    const bounded = policy.bounded ?? this.isMerged(tx, noteId);
    let remaining = historyLimit;
    const history: NoteMessageSnapshot[] = [];

    for (const { message, version } of rows) {
      if (!version || version.status !== 'complete')
        throw new StudyError('invalid_input', 'note has an unfinished message');

      if (version.text.length > remaining) {
        if ((bounded || mode === NoteMode.Assistant) && history.length > 0) break;

        throw new StudyError('not_enough', 'Active note messages exceed the context limit');
      }

      remaining -= version.text.length;
      history.push({
        messageId: message.id,
        versionId: version.id,
        role: message.role,
        text: version.text
      });
    }

    if (!history.length && !allowEmpty)
      throw new StudyError('invalid_input', 'note has no complete messages');

    return history.reverse();
  }

  /** A complete top-level message used as an attachment thread's root. */
  root(tx: Transaction, noteId: NoteId, messageId: MessageId): NoteMessageSnapshot {
    const row = this.selectedMessages(tx)
      .where(
        and(
          eq(messages.note_id, noteId),
          activeMessageCondition(),
          eq(messages.id, messageId),
          isNull(messages.thread_root)
        )
      )
      .get();

    if (!row?.version || row.version.status !== 'complete')
      throw new StudyError('invalid_input', 'thread root is unavailable');

    return {
      messageId: row.message.id,
      versionId: row.version.id,
      role: row.message.role,
      text: row.version.text
    };
  }

  isMerged(tx: Transaction, noteId: NoteId): boolean {
    return (
      tx.orm
        .select({ id: note_merges.note_id })
        .from(note_merges)
        .where(eq(note_merges.note_id, noteId))
        .get() !== undefined
    );
  }
}
