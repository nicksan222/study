import { Injectable } from '@nestjs/common';

import type { Transaction } from '#core/database/database.service';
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
  note_merges,
  note_pages,
  note_retired_intents,
  note_run_contexts,
  note_sources,
  notes,
  or,
  pages,
  sql
} from '#core/database/index';

import type {
  MessageId,
  NoteId,
  PageVersionId,
  PartId,
  SourceId,
  VersionId,
  ContentSnapshotId
} from '../../api/ids.ts';
import type { NoteMessageSnapshot } from '../entities/note-context.entity.ts';
import { NoteMode } from '../entities/note-mode.entity.ts';
import * as featureErrors from '../errors.ts';
import { activeMessageCondition, selectedMessages } from '../notes.repository.ts';
import type { ContextRow, HistoryPolicy, NoteMembership } from './note-context.types.ts';

/** Size limit, in characters, of captured message history. */
export const historyLimit = 200_000;

/** Captured run context rows, exact input pins and the note history they read. */
@Injectable()
export class NoteContextRepository {
  async note(tx: Transaction, id: NoteId) {
    const row = await tx.orm.select().from(notes).where(eq(notes.id, id)).get();

    if (!row) throw featureErrors.notFound('Note is unavailable');

    return row;
  }

  async byRequest(tx: Transaction, requestId: string): Promise<ContextRow | undefined> {
    return tx.orm
      .select()
      .from(note_run_contexts)
      .where(eq(note_run_contexts.request_id, requestId))
      .get();
  }

  async byIntent(
    tx: Transaction,
    noteId: NoteId,
    intentKey: string
  ): Promise<ContextRow | undefined> {
    return tx.orm
      .select()
      .from(note_run_contexts)
      .where(
        and(eq(note_run_contexts.note_id, noteId), eq(note_run_contexts.intent_key, intentKey))
      )
      .get();
  }

  async intentRetired(tx: Transaction, noteId: NoteId, intentKey: string): Promise<boolean> {
    return (
      (await tx.orm
        .select({ key: note_retired_intents.intent_key })
        .from(note_retired_intents)
        .where(
          and(
            eq(note_retired_intents.note_id, noteId),
            eq(note_retired_intents.intent_key, intentKey)
          )
        )
        .get()) !== undefined
    );
  }

  async requestRetired(tx: Transaction, requestId: string): Promise<boolean> {
    return (
      (await tx.orm
        .select({ key: note_retired_intents.intent_key })
        .from(note_retired_intents)
        .where(eq(note_retired_intents.request_id, requestId))
        .get()) !== undefined
    );
  }

  async insert(
    tx: Transaction,
    values: {
      requestId: string;
      noteId: NoteId;
      intentKey: string;
      intent: string;
      snapshot: string;
    }
  ): Promise<void> {
    await tx.orm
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

  async pinPage(tx: Transaction, requestId: string, versionId: PageVersionId): Promise<void> {
    await tx.orm
      .insert(note_context_pages)
      .values({ request_id: requestId, version_id: versionId })
      .onConflictDoNothing()
      .run();
  }

  async pinSource(
    tx: Transaction,
    requestId: string,
    input: { sourceId: SourceId; revision: bigint; snapshotId: ContentSnapshotId }
  ): Promise<void> {
    await tx.orm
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

  async versionMatches(tx: Transaction, item: NoteMessageSnapshot): Promise<boolean> {
    const version = await tx.orm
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

  async activeVersion(tx: Transaction, messageId: MessageId): Promise<VersionId | null> {
    return (
      (
        await tx.orm
          .select({ id: messages.active_version_id })
          .from(messages)
          .where(eq(messages.id, messageId))
          .get()
      )?.id ?? null
    );
  }

  async messageCount(tx: Transaction, noteId: NoteId): Promise<number> {
    return (
      (
        await tx.orm
          .select({ count: sql<number>`count(*)`.mapWith(Number) })
          .from(messages)
          .where(eq(messages.note_id, noteId))
          .get()
      )?.count ?? 0
    );
  }

  async threadRootMessage(tx: Transaction, part: PartId): Promise<MessageId | null> {
    return (
      (
        await tx.orm
          .select({ id: message_parts.message_id })
          .from(message_parts)
          .where(eq(message_parts.id, part))
          .get()
      )?.id ?? null
    );
  }

  /** Active pages, sources and attachment sources of a note scope. */
  async membership(
    tx: Transaction,
    noteId: NoteId,
    scope: { throughMessageId?: MessageId; threadRoot?: PartId }
  ): Promise<NoteMembership> {
    await this.note(tx, noteId);

    return {
      pages: (
        await tx.orm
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
      ).map((row) => row.id),
      deferredSourceIds: (
        await tx.orm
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
      ).flatMap((row) => (row.id === null ? [] : [row.id])),
      sources: (
        await tx.orm
          .select({ id: note_sources.source_id })
          .from(note_sources)
          .where(and(eq(note_sources.note_id, noteId), isNull(note_sources.archived_at)))
          .all()
      ).map((row) => row.id)
    };
  }

  /** Complete selected versions, newest first trimmed to the history limit, returned oldest first. */
  async history(
    tx: Transaction,
    noteId: NoteId,
    through: MessageId | undefined,
    threadRoot: PartId | undefined,
    allowEmpty: boolean,
    policy: HistoryPolicy = {}
  ): Promise<NoteMessageSnapshot[]> {
    const rows = await this.historyRows(tx, noteId, through, threadRoot, policy);
    const bounded = await this.historyBounded(tx, noteId, policy);
    let remaining = historyLimit;
    const history: NoteMessageSnapshot[] = [];

    for (const { message, version } of rows) {
      if (!version || version.status !== 'complete')
        throw featureErrors.invalidInput('note has an unfinished message');

      if (version.text.length > remaining) {
        if (bounded && history.length > 0) break;

        throw featureErrors.notEnough('Active note messages exceed the context limit');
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
      throw featureErrors.invalidInput('note has no complete messages');

    return history.reverse();
  }

  private async historyBounded(
    tx: Transaction,
    noteId: NoteId,
    policy: HistoryPolicy
  ): Promise<boolean> {
    const mode = (
      await tx.orm.select({ mode: notes.mode }).from(notes).where(eq(notes.id, noteId)).get()
    )?.mode;
    const bounded = policy.bounded ?? (await this.isMerged(tx, noteId));

    return bounded || mode === NoteMode.Assistant;
  }

  private async historyRows(
    tx: Transaction,
    noteId: NoteId,
    through: MessageId | undefined,
    threadRoot: PartId | undefined,
    policy: HistoryPolicy
  ) {
    return (
      await selectedMessages(tx)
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
    ).filter(
      ({ message, version }) =>
        !(
          policy.pendingAssistant === 'omit' &&
          message.role === 'assistant' &&
          version?.status === 'pending'
        )
    );
  }

  /** A complete top-level message used as an attachment thread's root. */
  async root(tx: Transaction, noteId: NoteId, messageId: MessageId): Promise<NoteMessageSnapshot> {
    const row = await selectedMessages(tx)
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
      throw featureErrors.invalidInput('thread root is unavailable');

    return {
      messageId: row.message.id,
      versionId: row.version.id,
      role: row.message.role,
      text: row.version.text
    };
  }

  async isMerged(tx: Transaction, noteId: NoteId): Promise<boolean> {
    return (
      (await tx.orm
        .select({ id: note_merges.note_id })
        .from(note_merges)
        .where(eq(note_merges.note_id, noteId))
        .get()) !== undefined
    );
  }
}
