import { Injectable } from '@nestjs/common';
import { notebookBodyCaptureKey, StudyError } from '@study/contracts';
import type {
  ExecutionCursor,
  MessageId,
  NoteId,
  NoteWorkKind,
  NoteSummaries,
  QuestionClassification,
  QuestionVersionInput,
  ReplyRequest,
  VersionId
} from '@study/contracts';
import {
  and,
  citations,
  desc,
  eq,
  inArray,
  isNull,
  or,
  message_section_titles,
  message_versions,
  messages,
  note_deletions,
  note_reply_requests,
  note_question_answers,
  note_run_contexts,
  notes,
  sql,
  workflow_instances,
  workflowEvents
} from '@study/db';

import type { Transaction } from '../core/database/database.service.ts';
import { NoteContextRepository } from './note-context.repository.ts';
import { activeMessageCondition, NotesRepository } from './notes.repository.ts';

type MessageRow = typeof messages.$inferSelect;

type VersionRow = typeof message_versions.$inferSelect;

export type NoteRow = typeof notes.$inferSelect;

export type QuestionVersion = { row: MessageRow; version: VersionRow };

export type SectionVersion = { message: MessageRow; version: VersionRow };

export type RunContextRow = typeof note_run_contexts.$inferSelect;

export type ReplyRequestRow = typeof note_reply_requests.$inferSelect;

export type StoredEventRow = typeof workflowEvents.$inferSelect;

export type WorkRow = {
  executionId: string;
  kind: NoteWorkKind;
  title: string | null;
  requestId: string;
};

export type SummaryRow = Omit<NoteSummaries['items'][number], 'excerpt' | 'running'> & {
  text: string | null;
};

const excerptSourceLength = 2000;

const eventCorrelation = sql<string>`json_extract(${workflow_instances.input}, '$.event.correlationId')`;

/** Qualified, so correlated subqueries name the outer note rather than their own `id`. */
const ownerNote = sql`${notes}.${sql.identifier('id')}`;

const eventIdOf = sql<string>`json_extract(${workflow_instances.input}, '$.event.eventId')`;

/** Title, question, section title and overview rows of notes; every method runs inside the caller's transaction. */
@Injectable()
export class NoteAuthoringRepository {
  constructor(
    private readonly context: NoteContextRepository,
    private readonly notes: NotesRepository
  ) {}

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

  questionAnswer(tx: Transaction, versionId: VersionId) {
    return tx.orm
      .select()
      .from(note_question_answers)
      .where(eq(note_question_answers.version_id, versionId))
      .get();
  }

  retainQuestionAnswer(
    tx: Transaction,
    versionId: VersionId,
    answer: ReplyRequest,
    guard: boolean
  ): void {
    tx.orm
      .insert(note_question_answers)
      .values({
        version_id: versionId,
        request_id: answer.requestId,
        answer_version_id: answer.versionId,
        answer_message_id: answer.messageId,
        question_guard: guard
      })
      .onConflictDoNothing({ target: note_question_answers.version_id })
      .run();
  }

  assertQuestionAnswer(tx: Transaction, requestId: string): void {
    const receipt = tx.orm
      .select()
      .from(note_question_answers)
      .where(eq(note_question_answers.request_id, requestId))
      .get();

    if (!receipt?.question_guard) return;

    const version = this.version(tx, receipt.version_id);
    const question =
      version &&
      this.questionVersion(tx, {
        messageId: version.message_id,
        expectedActiveVersionId: version.id
      });

    if (
      question?.row.question_kind !== 'question' ||
      question.row.question_version_id !== receipt.version_id
    )
      throw new StudyError('invalid_input', 'Question classification changed');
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
          WHERE sd.note_id = ${ownerNote} AND d.archived_at IS NULL AND sd.archived_at IS NULL
          AND NOT EXISTS(SELECT 1 FROM page_deletions deleted WHERE deleted.page_id=d.id)
          AND EXISTS (SELECT 1 FROM page_versions v WHERE v.page_id = d.id
            AND v.status = 'published' AND v.creator = 'agent'
            AND NOT EXISTS(SELECT 1 FROM page_retirements r WHERE r.version_id=v.id))
        )`,
        activity: sql<'idle' | 'generating' | 'processing' | 'answering'>`CASE
          WHEN EXISTS (
            SELECT 1 FROM page_transform_requests gr
            JOIN workflow_instances w ON json_extract(w.input, '$.event.correlationId') = gr.id
            WHERE gr.note_id = ${ownerNote} AND gr.cancelled = 0 AND gr.result_version_id IS NULL
              AND w.status IN ('running', 'suspended')
          ) THEN 'generating'
          WHEN EXISTS (
            SELECT 1 FROM note_reply_requests rr
            JOIN workflow_instances w ON json_extract(w.input, '$.event.correlationId') = rr.request_id
            WHERE rr.note_id = ${ownerNote} AND w.status IN ('running', 'suspended')
          ) THEN 'answering'
          WHEN EXISTS (
            SELECT 1 FROM messages msg JOIN message_parts part ON part.message_id = msg.id
            JOIN source_processing sp ON sp.source_id = part.source_id
            JOIN workflow_instances w ON json_extract(w.input, '$.event.correlationId') = sp.request_id
            WHERE msg.note_id = ${ownerNote} AND w.status IN ('running', 'suspended')
              AND (sp.published_request_id IS NULL OR sp.published_request_id != sp.request_id)
          ) THEN 'processing' ELSE 'idle' END`,
        text: sql<string | null>`substr(COALESCE((
          SELECT v.text FROM ${messages} JOIN ${message_versions} v ON v.id = ${messages.active_version_id}
          WHERE ${messages.note_id} = ${ownerNote} AND ${messages.capture_key} = ${notebookBodyCaptureKey}
            AND v.status = 'complete'
        ), (
          SELECT v.text FROM ${messages} JOIN ${message_versions} v ON v.id = ${messages.active_version_id}
          WHERE ${messages.note_id} = ${ownerNote} AND ${messages.role} = 'user'
            AND ${messages.thread_root} IS NULL AND v.status = 'complete' AND trim(v.text) != ''
            AND ${activeMessageCondition()}
          ORDER BY ${messages.id} LIMIT 1
        )), 1, ${excerptSourceLength})`
      })
      .from(notes)
      .all();
  }

  /** A note's unfinished runs, newest first, each with the request that owns it. */
  workItems(tx: Transaction, noteId: NoteId, limit: number, before?: ExecutionCursor): WorkRow[] {
    const event = (path: string) =>
      sql`json_extract(${workflow_instances.input}, ${`$.event.${path}`})`;
    const transform = sql`EXISTS (
      SELECT 1 FROM page_transform_requests r WHERE r.note_id = ${noteId} AND r.id = ${eventCorrelation}
    )`;
    const reply = sql`EXISTS (
      SELECT 1 FROM note_reply_requests r
      WHERE r.note_id = ${noteId} AND r.request_id = ${eventCorrelation}
    )`;
    const attachment = sql`EXISTS (
      SELECT 1 FROM messages m
      JOIN message_parts p ON p.message_id = m.id
      JOIN source_processing sp ON sp.source_id = p.source_id
      WHERE m.note_id = ${noteId} AND sp.request_id = ${eventCorrelation}
    )`;
    const sectionTitle = sql`${event('type')} = 'NoteSectionTitleRequested'
      AND EXISTS (SELECT 1 FROM messages
        JOIN message_versions ON message_versions.id = messages.active_version_id
        JOIN notes ON notes.id = messages.note_id
        WHERE messages.id = CAST(${event('messageId')} AS INTEGER)
          AND messages.note_id = ${noteId}
          AND message_versions.id = CAST(${event('versionId')} AS INTEGER)
          AND message_versions.message_id = messages.id AND message_versions.status = 'complete'
          AND messages.format = 'text' AND notes.mode = 'notebook' AND notes.archived_at IS NULL
          AND ${activeMessageCondition()}
          AND NOT EXISTS (SELECT 1 FROM note_deletions d WHERE d.note_id = notes.id))
      AND NOT EXISTS (SELECT 1 FROM message_section_titles completed_title
        WHERE completed_title.version_id = CAST(${event('versionId')} AS INTEGER))`;
    const title = sql`(${event('type')} = 'NoteTitleRequested'
      AND ${event('noteId')} = ${String(noteId)}) OR (${sectionTitle})`;
    const admission = sql`${workflow_instances}.rowid`;

    return tx.orm
      .select({
        executionId: workflow_instances.id,
        requestId: eventCorrelation,
        kind: sql<NoteWorkKind>`CASE WHEN ${transform} THEN 'transform'
          WHEN ${reply} THEN 'reply' WHEN ${attachment} THEN 'attachment' ELSE 'title' END`,
        title: sql<string | null>`CASE WHEN ${transform} THEN (
          SELECT json_extract(r.request, '$.title') FROM page_transform_requests r
          WHERE r.note_id = ${noteId} AND r.id = ${eventCorrelation}
        ) WHEN ${attachment} THEN (
          SELECT p.source_name FROM messages m
          JOIN message_parts p ON p.message_id = m.id
          JOIN source_processing sp ON sp.source_id = p.source_id
          WHERE m.note_id = ${noteId} AND sp.request_id = ${eventCorrelation}
          ORDER BY p.id LIMIT 1
        ) ELSE NULL END`
      })
      .from(workflow_instances)
      .where(
        and(
          inArray(workflow_instances.status, ['pending', 'running', 'compensating', 'suspended']),
          or(transform, reply, attachment, sql`(${title})`),
          before === undefined
            ? undefined
            : sql`(${workflow_instances.created_at}, ${admission}) < (${before.createdAtMs},
                (SELECT cursor.rowid FROM ${workflow_instances} cursor
                 WHERE cursor.${sql.identifier(workflow_instances.id.name)} = ${before.id}))`
        )
      )
      .orderBy(desc(workflow_instances.created_at), desc(admission))
      .limit(limit)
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
    return this.context.generationRetired(tx, requestId);
  }

  messageVersion(tx: Transaction, id: VersionId): VersionRow | undefined {
    return this.version(tx, id);
  }

  private version(tx: Transaction, id: VersionId): VersionRow | undefined {
    return tx.orm.select().from(message_versions).where(eq(message_versions.id, id)).get();
  }

  isDeleting(tx: Transaction, noteId: NoteId): boolean {
    return this.notes.isDeleting(tx, noteId);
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
