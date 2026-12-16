import { Injectable } from '@nestjs/common';
import type { ExecutionCursor } from '@study/server/api';

import type { Transaction } from '#core/database/database.service';
import {
  executionEventCorrelationId,
  executionEventId,
  executionEventType
} from '#core/database/execution-event-sql';
import { executionOrder, executionsBefore } from '#core/database/execution-pagination';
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
  note_run_contexts,
  notes,
  sql,
  workflow_instances,
  workflowEvents
} from '#core/database/index';

import type { MessageId, NoteId, VersionId } from '../../api/ids.ts';
import type { QuestionVersionInput } from '../dto/message-inputs.dto.ts';
import type { QuestionClassification } from '../entities/chat-message.entity.ts';
import type { NoteWorkKind } from '../entities/note-work.entity.ts';
import { activeMessageCondition, noteDeleting } from '../notes.repository.ts';
import type { MessageRow, NoteRow, VersionRow } from '../notes.types.ts';
import { notebookBodyCaptureKey } from '../support/notebook-body.shared.ts';
import type {
  QuestionVersion,
  ReplyRequestRow,
  RunContextRow,
  SectionVersion,
  StoredEventRow,
  SummaryRow,
  WorkRow
} from './note-authoring.types.ts';

const excerptSourceLength = 2000;

const eventCorrelation = executionEventCorrelationId(workflow_instances.input);

/** Qualified, so correlated subqueries name the outer note rather than their own `id`. */
const ownerNote = sql`${notes}.${sql.identifier('id')}`;

const eventIdOf = executionEventId(workflow_instances.input);

/** Title, question, section title and overview rows of notes; every method runs inside the caller's transaction. */
@Injectable()
export class NoteAuthoringRepository {
  async note(tx: Transaction, id: NoteId): Promise<NoteRow | undefined> {
    return tx.orm.select().from(notes).where(eq(notes.id, id)).get();
  }

  async titleEvent(tx: Transaction, requestId: string): Promise<StoredEventRow | undefined> {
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

  async latestTitleEvent(tx: Transaction, noteId: NoteId): Promise<string | undefined> {
    return (
      await tx.orm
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
        .get()
    )?.eventId;
  }

  async titleRequested(tx: Transaction, noteId: NoteId, contextRevision: bigint): Promise<boolean> {
    return (
      (await tx.orm
        .select({ eventId: workflowEvents.eventId })
        .from(workflowEvents)
        .where(
          and(
            eq(workflowEvents.type, 'NoteTitleRequested'),
            sql`json_extract(${workflowEvents.payload}, '$.noteId') = ${String(noteId)}`,
            sql`json_extract(${workflowEvents.payload}, '$.contextRevision') = ${String(contextRevision)}`
          )
        )
        .get()) !== undefined
    );
  }

  async setGeneratedTitle(
    tx: Transaction,
    id: NoteId,
    title: string,
    timestamp: bigint
  ): Promise<void> {
    await tx.orm
      .update(notes)
      .set({ title, title_source: 'generated', updated_at: timestamp })
      .where(eq(notes.id, id))
      .run();
  }

  async eventExists(tx: Transaction, eventId: string): Promise<boolean> {
    return (
      (await tx.orm
        .select({ eventId: workflowEvents.eventId })
        .from(workflowEvents)
        .where(eq(workflowEvents.eventId, eventId))
        .get()) !== undefined
    );
  }

  /** The user's text note version, when it is still the one a question refers to. */
  async questionVersion(
    tx: Transaction,
    input: QuestionVersionInput
  ): Promise<QuestionVersion | undefined> {
    const row = await tx.orm
      .select()
      .from(messages)
      .where(and(eq(messages.id, input.messageId), activeMessageCondition()))
      .get();

    if (row?.role !== 'user' || row.format !== 'text' || (await noteDeleting(tx, row.note_id)))
      return undefined;

    const version = await this.version(tx, input.expectedActiveVersionId);

    if (version?.message_id !== row.id || version.status !== 'complete') return undefined;

    if (row.active_version_id !== version.id && !(await this.isAnswerSelection(tx, row, version)))
      return undefined;

    return { row, version };
  }

  async classifyQuestion(
    tx: Transaction,
    input: QuestionVersionInput & QuestionClassification,
    origin: 'automatic' | 'manual'
  ): Promise<void> {
    await tx.orm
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
  async sectionVersion(
    tx: Transaction,
    messageId: MessageId,
    versionId: VersionId
  ): Promise<SectionVersion | undefined> {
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

  async sectionTitle(tx: Transaction, versionId: VersionId): Promise<string | null> {
    return (
      (
        await tx.orm
          .select({ title: message_section_titles.title })
          .from(message_section_titles)
          .where(eq(message_section_titles.version_id, versionId))
          .get()
      )?.title ?? null
    );
  }

  async insertSectionTitle(tx: Transaction, versionId: VersionId, title: string): Promise<void> {
    await tx.orm
      .insert(message_section_titles)
      .values({ version_id: versionId, title })
      .onConflictDoNothing({ target: message_section_titles.version_id })
      .run();
  }

  async eventIds(
    tx: Transaction,
    type: StoredEventRow['type'],
    correlationId: string
  ): Promise<string[]> {
    return (
      await tx.orm
        .select({ id: workflowEvents.eventId })
        .from(workflowEvents)
        .where(and(eq(workflowEvents.type, type), eq(workflowEvents.correlationId, correlationId)))
        .orderBy(sql`rowid`)
        .all()
    ).map((row) => row.id);
  }

  /** Statuses of the runs an event started. */
  async runStatuses(tx: Transaction, correlationId: string, eventId: string): Promise<string[]> {
    return (
      await tx.orm
        .select({ status: workflow_instances.status })
        .from(workflow_instances)
        .where(and(eq(eventCorrelation, correlationId), eq(eventIdOf, eventId)))
        .all()
    ).map((row) => row.status);
  }

  /** Every note with its published page count, current background work and opening text. */
  async summaries(tx: Transaction): Promise<SummaryRow[]> {
    const generatedPageCount = sql<bigint>`(
      SELECT count(*) FROM note_pages sd
      JOIN pages d ON d.id = sd.page_id
      WHERE sd.note_id = ${ownerNote} AND d.archived_at IS NULL AND sd.archived_at IS NULL
      AND NOT EXISTS(SELECT 1 FROM page_deletions deleted WHERE deleted.page_id=d.id)
      AND EXISTS (SELECT 1 FROM page_versions v WHERE v.page_id = d.id
        AND v.status = 'published' AND v.creator = 'agent'
        AND NOT EXISTS(SELECT 1 FROM page_retirements r WHERE r.version_id=v.id))
    )`;
    const runCorrelation = executionEventCorrelationId(sql`w.input`);
    const generating = sql`EXISTS (
      SELECT 1 FROM page_transform_requests gr
      JOIN workflow_instances w ON ${runCorrelation} = gr.id
      WHERE gr.note_id = ${ownerNote} AND gr.cancelled = 0 AND gr.result_version_id IS NULL
        AND w.status IN ('running', 'suspended')
    )`;
    const answering = sql`EXISTS (
      SELECT 1 FROM note_reply_requests rr
      JOIN workflow_instances w ON ${runCorrelation} = rr.request_id
      WHERE rr.note_id = ${ownerNote} AND w.status IN ('running', 'suspended')
    )`;
    const processing = sql`EXISTS (
      SELECT 1 FROM messages msg JOIN message_parts part ON part.message_id = msg.id
      JOIN source_processing sp ON sp.source_id = part.source_id
      JOIN workflow_instances w ON ${runCorrelation} = sp.request_id
      WHERE msg.note_id = ${ownerNote} AND w.status IN ('running', 'suspended')
        AND (sp.published_request_id IS NULL OR sp.published_request_id != sp.request_id)
    )`;
    const activity = sql<SummaryRow['activity']>`CASE
      WHEN ${generating} THEN 'generating'
      WHEN ${answering} THEN 'answering'
      WHEN ${processing} THEN 'processing'
      ELSE 'idle' END`;
    const text = sql<string | null>`substr(COALESCE((
      SELECT v.text FROM ${messages} JOIN ${message_versions} v ON v.id = ${messages.active_version_id}
      WHERE ${messages.note_id} = ${ownerNote} AND ${messages.capture_key} = ${notebookBodyCaptureKey}
        AND v.status = 'complete'
    ), (
      SELECT v.text FROM ${messages} JOIN ${message_versions} v ON v.id = ${messages.active_version_id}
      WHERE ${messages.note_id} = ${ownerNote} AND ${messages.role} = 'user'
        AND ${messages.thread_root} IS NULL AND v.status = 'complete' AND trim(v.text) != ''
        AND ${activeMessageCondition()}
      ORDER BY ${messages.id} LIMIT 1
    )), 1, ${excerptSourceLength})`;

    return tx.orm.select({ id: notes.id, generatedPageCount, activity, text }).from(notes).all();
  }

  /** A note's unfinished runs, newest first, each with the request that owns it. */
  async workItems(
    tx: Transaction,
    noteId: NoteId,
    limit: number,
    before?: ExecutionCursor
  ): Promise<WorkRow[]> {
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
    const eventType = executionEventType(workflow_instances.input);
    const sectionTitle = sql`${eventType} = 'NoteSectionTitleRequested'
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
    const title = sql`(${eventType} = 'NoteTitleRequested'
      AND ${event('noteId')} = ${String(noteId)}) OR (${sectionTitle})`;
    const workTitle = sql<string | null>`CASE WHEN ${transform} THEN (
      SELECT json_extract(r.request, '$.title') FROM page_transform_requests r
      WHERE r.note_id = ${noteId} AND r.id = ${eventCorrelation}
    ) WHEN ${attachment} THEN (
      SELECT p.source_name FROM messages m
      JOIN message_parts p ON p.message_id = m.id
      JOIN source_processing sp ON sp.source_id = p.source_id
      WHERE m.note_id = ${noteId} AND sp.request_id = ${eventCorrelation}
      ORDER BY p.id LIMIT 1
    ) ELSE NULL END`;

    return tx.orm
      .select({
        executionId: workflow_instances.id,
        // Note work is owned by a request and its events carry that request ID.
        requestId: sql<string>`${eventCorrelation}`,
        kind: sql<NoteWorkKind>`CASE WHEN ${transform} THEN 'transform'
          WHEN ${reply} THEN 'reply' WHEN ${attachment} THEN 'attachment' ELSE 'title' END`,
        title: workTitle
      })
      .from(workflow_instances)
      .where(
        and(
          inArray(workflow_instances.status, ['pending', 'running', 'compensating', 'suspended']),
          or(transform, reply, attachment, sql`(${title})`),
          executionsBefore(before)
        )
      )
      .orderBy(...executionOrder)
      .limit(limit)
      .all();
  }

  /** Whether a note deletion has not finished cleaning up. */
  async deletionPending(tx: Transaction): Promise<boolean> {
    return (
      (await tx.orm
        .select({ id: note_deletions.note_id })
        .from(note_deletions)
        .where(sql`${note_deletions.status} != 'completed'`)
        .limit(1)
        .get()) !== undefined
    );
  }

  async selections(tx: Transaction): Promise<string[]> {
    return (await tx.orm.select({ selection: notes.selection }).from(notes).all()).map(
      (row) => row.selection
    );
  }

  async runContexts(tx: Transaction): Promise<RunContextRow[]> {
    return tx.orm.select().from(note_run_contexts).all();
  }

  async replyRequests(tx: Transaction): Promise<ReplyRequestRow[]> {
    return tx.orm.select().from(note_reply_requests).all();
  }

  async anchors(tx: Transaction): Promise<string[]> {
    return (await tx.orm.select({ anchor: citations.anchor }).from(citations).all()).map(
      (row) => row.anchor
    );
  }

  async messageVersion(tx: Transaction, id: VersionId): Promise<VersionRow | undefined> {
    return this.version(tx, id);
  }

  private async version(tx: Transaction, id: VersionId): Promise<VersionRow | undefined> {
    return tx.orm.select().from(message_versions).where(eq(message_versions.id, id)).get();
  }

  /** A question whose active version is an answer based on the asked version. */
  private async isAnswerSelection(
    tx: Transaction,
    row: MessageRow,
    version: VersionRow
  ): Promise<boolean> {
    if (row.question_version_id !== version.id || row.active_version_id === null) return false;

    const active = await this.version(tx, row.active_version_id);

    return (
      active?.message_id === row.id && active.origin === 'answer' && active.based_on === version.id
    );
  }
}
