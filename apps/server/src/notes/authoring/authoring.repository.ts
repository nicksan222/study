import { Injectable } from '@nestjs/common';
import { notebookBodyCaptureKey } from '@study/contracts';
import type {
  MessageId,
  NoteId,
  NoteSummaries,
  QuestionClassification,
  QuestionVersionInput,
  VersionId
} from '@study/contracts';
import {
  and,
  citations,
  desc,
  eq,
  isNull,
  message_section_titles,
  message_versions,
  messages,
  note_deletions,
  note_reply_requests,
  note_run_contexts,
  notes,
  sql,
  workflow_instances,
  workflow_retired_correlations,
  workflowEvents
} from '@study/db';

import type { Transaction } from '../../core/database/database.service.ts';
import { activeMessageCondition } from '../notes.repository.ts';

type MessageRow = typeof messages.$inferSelect;

type VersionRow = typeof message_versions.$inferSelect;

export type NoteRow = typeof notes.$inferSelect;

export type QuestionVersion = { row: MessageRow; version: VersionRow };

export type SectionVersion = { message: MessageRow; version: VersionRow };

export type RunContextRow = typeof note_run_contexts.$inferSelect;

export type ReplyRequestRow = typeof note_reply_requests.$inferSelect;

export type StoredEventRow = typeof workflowEvents.$inferSelect;

export type SummaryRow = Omit<NoteSummaries['items'][number], 'excerpt' | 'running'> & {
  text: string | null;
};

const excerptSourceLength = 2000;

const eventCorrelation = sql<string>`json_extract(${workflow_instances.input}, '$.event.correlationId')`;

const eventIdOf = sql<string>`json_extract(${workflow_instances.input}, '$.event.eventId')`;

/** Title, question, section title and overview rows of notes; every method runs inside the caller's transaction. */
@Injectable()
export class AuthoringRepository {
  note(tx: Transaction, id: NoteId): NoteRow | undefined {
    return tx.orm.select().from(notes).where(eq(notes.id, id)).get();
  }

  titleEvent(tx: Transaction, requestId: string): StoredEventRow | undefined {
    return tx.orm
      .select()
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, 'NoteTitleRequested'),
          eq(workflowEvents.correlationId, requestId)
        )
      )
      .get();
  }

  latestTitleEvent(tx: Transaction, noteId: NoteId): string | undefined {
    return tx.orm
      .select({ eventId: workflowEvents.eventId })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.type, 'NoteTitleRequested'),
          sql`json_extract(${workflowEvents.payload}, '$.noteId') = ${String(noteId)}`
        )
      )
      .orderBy(desc(sql`rowid`))
      .limit(1)
      .get()?.eventId;
  }

  titleRequested(tx: Transaction, noteId: NoteId, contextRevision: bigint): boolean {
    return (
      tx.orm
        .select({ eventId: workflowEvents.eventId })
        .from(workflowEvents)
        .where(
          and(
            eq(workflowEvents.type, 'NoteTitleRequested'),
            sql`json_extract(${workflowEvents.payload}, '$.noteId') = ${String(noteId)}`,
            sql`json_extract(${workflowEvents.payload}, '$.contextRevision') = ${String(contextRevision)}`
          )
        )
        .get() !== undefined
    );
  }

  setGeneratedTitle(tx: Transaction, id: NoteId, title: string, timestamp: bigint): void {
    tx.orm
      .update(notes)
      .set({ title, title_source: 'generated', updated_at: timestamp })
      .where(eq(notes.id, id))
      .run();
  }

  eventExists(tx: Transaction, eventId: string): boolean {
    return (
      tx.orm
        .select({ eventId: workflowEvents.eventId })
        .from(workflowEvents)
        .where(eq(workflowEvents.eventId, eventId))
        .get() !== undefined
    );
  }

  /** The user's text note version, when it is still the one a question refers to. */
  questionVersion(tx: Transaction, input: QuestionVersionInput): QuestionVersion | undefined {
    const row = tx.orm
      .select()
      .from(messages)
      .where(and(eq(messages.id, input.messageId), activeMessageCondition()))
      .get();

    if (row?.role !== 'user' || row.format !== 'text' || this.isDeleting(tx, row.note_id))
      return undefined;

    const version = this.version(tx, input.expectedActiveVersionId);

    if (version?.message_id !== row.id || version.status !== 'complete') return undefined;

    if (row.active_version_id !== version.id && !this.isAnswerSelection(tx, row, version))
      return undefined;

    return { row, version };
  }

  classifyQuestion(
    tx: Transaction,
    input: QuestionVersionInput & QuestionClassification,
    origin: 'automatic' | 'manual'
  ): void {
    tx.orm
      .update(messages)
      .set({
        question_kind: input.kind,
        question_origin: origin,
        question_version_id: input.expectedActiveVersionId
      })
      .where(eq(messages.id, input.messageId))
      .run();
  }

  /** The active text section of an available notebook, when `versionId` is still active. */
  sectionVersion(
    tx: Transaction,
    messageId: MessageId,
    versionId: VersionId
  ): SectionVersion | undefined {
    return tx.orm
      .select({ message: messages, version: message_versions })
      .from(messages)
      .innerJoin(message_versions, eq(message_versions.id, messages.active_version_id))
      .innerJoin(notes, eq(notes.id, messages.note_id))
      .where(
        and(
          eq(messages.id, messageId),
          eq(message_versions.id, versionId),
          eq(message_versions.message_id, messages.id),
          eq(message_versions.status, 'complete'),
          eq(messages.format, 'text'),
          eq(notes.mode, 'notebook'),
          isNull(notes.archived_at),
          activeMessageCondition(),
          sql`${message_versions.text} <> ''`,
          sql`NOT EXISTS (SELECT 1 FROM note_deletions d WHERE d.note_id=${notes.id})`
        )
      )
      .get();
  }

  sectionTitle(tx: Transaction, versionId: VersionId): string | null {
    return (
      tx.orm
        .select({ title: message_section_titles.title })
        .from(message_section_titles)
        .where(eq(message_section_titles.version_id, versionId))
        .get()?.title ?? null
    );
  }

  insertSectionTitle(tx: Transaction, versionId: VersionId, title: string): void {
    tx.orm
      .insert(message_section_titles)
      .values({ version_id: versionId, title })
      .onConflictDoNothing({ target: message_section_titles.version_id })
      .run();
  }

  eventIds(tx: Transaction, type: StoredEventRow['type'], correlationId: string): string[] {
    return tx.orm
      .select({ id: workflowEvents.eventId })
      .from(workflowEvents)
      .where(and(eq(workflowEvents.type, type), eq(workflowEvents.correlationId, correlationId)))
      .orderBy(sql`rowid`)
      .all()
      .map((row) => row.id);
  }

  /** Statuses of the runs an event started. */
  runStatuses(tx: Transaction, correlationId: string, eventId: string): string[] {
    return tx.orm
      .select({ status: workflow_instances.status })
      .from(workflow_instances)
      .where(and(eq(eventCorrelation, correlationId), eq(eventIdOf, eventId)))
      .all()
      .map((row) => row.status);
  }

  /** Every note with its published page count, current background work and opening text. */
  summaries(tx: Transaction): SummaryRow[] {
    return tx.orm
      .select({
        id: notes.id,
        generatedPageCount: sql<bigint>`(
          SELECT count(*) FROM note_pages sd
          JOIN pages d ON d.id = sd.page_id
          WHERE sd.note_id = ${notes.id} AND d.archived_at IS NULL AND sd.archived_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM page_deletions deleted WHERE deleted.page_id=d.id)
          AND EXISTS (SELECT 1 FROM page_versions v WHERE v.page_id = d.id
            AND v.status = 'published' AND v.creator = 'agent'
            AND NOT EXISTS(SELECT 1 FROM page_retirements r WHERE r.version_id=v.id))
        )`,
        activity: sql<'idle' | 'generating' | 'processing' | 'answering'>`CASE
          WHEN EXISTS (
            SELECT 1 FROM page_transform_requests gr
            JOIN workflow_instances w ON json_extract(w.input, '$.event.correlationId') = gr.id
            WHERE gr.note_id = ${notes.id} AND gr.cancelled = 0 AND gr.result_version_id IS NULL
              AND w.status IN ('running', 'suspended')
          ) THEN 'generating'
          WHEN EXISTS (
            SELECT 1 FROM note_reply_requests rr
            JOIN workflow_instances w ON json_extract(w.input, '$.event.correlationId') = rr.request_id
            WHERE rr.note_id = ${notes.id} AND w.status IN ('running', 'suspended')
          ) THEN 'answering'
          WHEN EXISTS (
            SELECT 1 FROM messages msg JOIN message_parts part ON part.message_id = msg.id
            JOIN source_processing sp ON sp.source_id = part.source_id
            JOIN workflow_instances w ON json_extract(w.input, '$.event.correlationId') = sp.request_id
            WHERE msg.note_id = ${notes.id} AND w.status IN ('running', 'suspended')
              AND (sp.published_request_id IS NULL OR sp.published_request_id != sp.request_id)
          ) THEN 'processing' ELSE 'idle' END`,
        text: sql<string | null>`substr(COALESCE((
          SELECT v.text FROM ${messages} JOIN ${message_versions} v ON v.id = ${messages.active_version_id}
          WHERE ${messages.note_id} = ${notes.id} AND ${messages.capture_key} = ${notebookBodyCaptureKey}
            AND v.status = 'complete'
        ), (
          SELECT v.text FROM ${messages} JOIN ${message_versions} v ON v.id = ${messages.active_version_id}
          WHERE ${messages.note_id} = ${notes.id} AND ${messages.role} = 'user'
            AND ${messages.thread_root} IS NULL AND v.status = 'complete' AND trim(v.text) != ''
            AND ${activeMessageCondition()}
          ORDER BY ${messages.id} LIMIT 1
        )), 1, ${excerptSourceLength})`
      })
      .from(notes)
      .all();
  }

  /** Whether a note deletion has not finished cleaning up. */
  deletionPending(tx: Transaction): boolean {
    return (
      tx.orm
        .select({ id: note_deletions.note_id })
        .from(note_deletions)
        .where(sql`${note_deletions.status} != 'completed'`)
        .limit(1)
        .get() !== undefined
    );
  }

  selections(tx: Transaction): string[] {
    return tx.orm
      .select({ selection: notes.selection })
      .from(notes)
      .all()
      .map((row) => row.selection);
  }

  runContexts(tx: Transaction): RunContextRow[] {
    return tx.orm.select().from(note_run_contexts).all();
  }

  replyRequests(tx: Transaction): ReplyRequestRow[] {
    return tx.orm.select().from(note_reply_requests).all();
  }

  anchors(tx: Transaction): string[] {
    return tx.orm
      .select({ anchor: citations.anchor })
      .from(citations)
      .all()
      .map((row) => row.anchor);
  }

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

  messageVersion(tx: Transaction, id: VersionId): VersionRow | undefined {
    return this.version(tx, id);
  }

  private version(tx: Transaction, id: VersionId): VersionRow | undefined {
    return tx.orm.select().from(message_versions).where(eq(message_versions.id, id)).get();
  }

  private isDeleting(tx: Transaction, noteId: NoteId): boolean {
    return (
      tx.orm
        .select({ id: note_deletions.note_id })
        .from(note_deletions)
        .where(eq(note_deletions.note_id, noteId))
        .get() !== undefined
    );
  }

  /** A question whose active version is an answer based on the asked version. */
  private isAnswerSelection(tx: Transaction, row: MessageRow, version: VersionRow): boolean {
    if (row.question_version_id !== version.id || row.active_version_id === null) return false;

    const active = this.version(tx, row.active_version_id);

    return (
      active?.message_id === row.id && active.origin === 'answer' && active.based_on === version.id
    );
  }
}
