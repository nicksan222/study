import { Injectable } from '@nestjs/common';
import { anchorSchema } from '@study/server/api';

import type { Transaction } from '#core/database/database.service';
import {
  and,
  asc,
  citations,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  lt,
  message_parts,
  message_section_titles,
  message_versions,
  messages,
  note_deletion_correlations,
  note_deletions,
  note_pages,
  note_question_answers,
  note_retired_intents,
  note_run_contexts,
  note_sources,
  notes,
  or,
  page_deletions,
  pages,
  project_notes,
  projects,
  recordings,
  sources,
  sql,
  workflow_retired_correlations,
  workflowEvents
} from '#core/database/index';
import { parseStored, stringify } from '#core/workflows/schema-json.service';

import { errorKindSchema } from '../api/errors.ts';
import type { MessageId, NoteId, PartId, ProjectId, SourceId, VersionId } from '../api/ids.ts';
import type { NotePage, NotePageInput } from './dto/note-page.dto.ts';
import type { ArchivedNoteItem } from './entities/archived-note-item.entity.ts';
import type { ChatMessage, MessageCitation } from './entities/chat-message.entity.ts';
import { selectionTargetsSchema } from './entities/note-context.entity.ts';
import type { NoteSelection, NoteMessageSnapshot } from './entities/note-context.entity.ts';
import type { NoteDeletion } from './entities/note-deletion.entity.ts';
import { NoteMode } from './entities/note-mode.entity.ts';
import type { Note } from './entities/note.entity.ts';
import * as featureErrors from './errors.ts';
import type { CitationRow, NoteRow, VersionInsert } from './notes.types.ts';
import { notebookBodyCaptureKey } from './support/notebook-body.shared.ts';

export function selectedMessages(tx: Transaction) {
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

export async function readNotebookBody(
  tx: Transaction,
  noteId: NoteId
): Promise<NoteMessageSnapshot | undefined> {
  const row = await selectedMessages(tx)
    .where(and(eq(messages.note_id, noteId), eq(messages.capture_key, notebookBodyCaptureKey)))
    .get();

  if (!row) return undefined;

  if (!row.version || row.version.status !== 'complete')
    throw featureErrors.invalidInput('Notebook body version is unavailable');

  return {
    messageId: row.message.id,
    versionId: row.version.id,
    role: row.message.role,
    text: row.version.text
  };
}

export async function noteDeleting(tx: Transaction, id: NoteId): Promise<boolean> {
  return (
    (await tx.orm
      .select({ id: note_deletions.note_id })
      .from(note_deletions)
      .where(eq(note_deletions.note_id, id))
      .get()) !== undefined
  );
}

export async function generationRetired(tx: Transaction, requestId: string): Promise<boolean> {
  return (
    (await tx.orm
      .select({ id: workflow_retired_correlations.correlation_id })
      .from(workflow_retired_correlations)
      .where(
        and(
          eq(workflow_retired_correlations.correlation_id, requestId),
          eq(workflow_retired_correlations.event_type, 'NoteGenerationRequested')
        )
      )
      .get()) !== undefined
  );
}

/** Membership filter: `undefined` is every note, `null` notes outside any project. */
function projectMembership(project: ProjectId | null | undefined) {
  if (project === undefined) return undefined;

  return project === null
    ? sql`NOT EXISTS (SELECT 1 FROM ${project_notes} WHERE ${project_notes.note_id} = ${notes.id})`
    : sql`EXISTS (SELECT 1 FROM ${project_notes} WHERE ${project_notes.note_id} = ${notes.id} AND ${project_notes.project_id} = ${project})`;
}

/** Messages that are visible: not archived, not replying to an archived message, not in an archived thread. */
export function activeMessageCondition() {
  return sql`${messages.archived_at} IS NULL
    AND NOT EXISTS (SELECT 1 FROM messages parent WHERE parent.id = ${messages.reply_to} AND parent.archived_at IS NOT NULL)
    AND NOT EXISTS (SELECT 1 FROM message_parts root_part JOIN messages root_note ON root_note.id=root_part.message_id
      WHERE root_part.id=${messages.thread_root} AND (root_note.archived_at IS NOT NULL
      OR EXISTS (SELECT 1 FROM note_sources source_link WHERE source_link.note_id=${messages.note_id}
        AND source_link.source_id=root_part.source_id AND source_link.archived_at IS NOT NULL)))`;
}

function citationInput(row: CitationRow): MessageCitation['input'] {
  if (row.authored_version_id !== null) return { kind: 'page', versionId: row.authored_version_id };

  if (row.source_id !== null && row.source_revision !== null && row.document_id !== null)
    return {
      kind: 'source',
      sourceId: row.source_id,
      revision: row.source_revision,
      snapshotId: row.document_id
    } as MessageCitation['input'];

  return null;
}

function citation(row: CitationRow): MessageCitation {
  const input = citationInput(row);
  const exact =
    input !== null &&
    row.document_id !== null &&
    row.block_id !== null &&
    row.range_start !== null &&
    row.range_end !== null;

  return {
    origin: 'agent',
    precision: exact ? 'exact' : 'approximate',
    support: { state: 'unassessed' },
    marker: Number(row.marker),
    sourceId: row.source_id,
    input,
    documentId: row.document_id,
    blockId: row.block_id,
    rangeStart: row.range_start === null ? null : Number(row.range_start),
    rangeEnd: row.range_end === null ? null : Number(row.range_end),
    sourceName: row.source_name,
    anchor: anchorSchema.parse(JSON.parse(row.anchor)),
    quote: row.quote
  };
}

/** Note, message, body, archive, selection and deletion rows; every method runs inside the caller's transaction. */
@Injectable()
export class NotesRepository {
  private required(note: Note | null): Note {
    if (!note) throw featureErrors.notFound('note not found');

    return note;
  }

  private present(row: NoteRow, projectIds: ProjectId[]): Note {
    return {
      projectIds,
      id: row.id,
      title: row.title,
      titleSource: row.title_source,
      archivedAt: row.archived_at,
      createdAt: row.created_at,
      updatedAt: row.updated_at
    };
  }

  async find(tx: Transaction, id: NoteId): Promise<Note | null> {
    const row = await tx.orm.select().from(notes).where(eq(notes.id, id)).get();

    return row ? await this.presentRow(tx, row) : null;
  }

  async requireNote(tx: Transaction, id: NoteId): Promise<Note> {
    return this.required(await this.find(tx, id));
  }

  async mode(tx: Transaction, id: NoteId): Promise<NoteMode | null> {
    return (
      (await tx.orm.select({ mode: notes.mode }).from(notes).where(eq(notes.id, id)).get())?.mode ??
      null
    );
  }

  async requireNotebook(tx: Transaction, id: NoteId): Promise<Note> {
    if ((await this.mode(tx, id)) !== NoteMode.Notebook)
      throw featureErrors.notFound('Notebook note not found');

    return this.requireNote(tx, id);
  }

  async assistantChild(tx: Transaction, id: NoteId): Promise<NoteId | null> {
    return (
      (
        await tx.orm
          .select({ id: notes.id })
          .from(notes)
          .where(eq(notes.assistant_for_note_id, id))
          .get()
      )?.id ?? null
    );
  }

  async assistantScope(tx: Transaction, id: NoteId): Promise<NoteId | null> {
    return (
      (
        await tx.orm
          .select({ scope: notes.assistant_for_note_id })
          .from(notes)
          .where(eq(notes.id, id))
          .get()
      )?.scope ?? null
    );
  }

  async projectExists(tx: Transaction, id: ProjectId): Promise<boolean> {
    return (
      (await tx.orm.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get()) !==
      undefined
    );
  }

  async count(tx: Transaction, project: ProjectId | null | undefined): Promise<bigint> {
    return (
      (
        await tx.orm
          .select({ count: sql<bigint>`count(*)` })
          .from(notes)
          .where(and(eq(notes.mode, NoteMode.Notebook), projectMembership(project)))
          .get()
      )?.count ?? 0n
    );
  }

  /** Notebook notes, most recently updated first. */
  async list(tx: Transaction, input: NotePageInput): Promise<NotePage> {
    const { before, limit } = input;

    const rows = await tx.orm
      .select()
      .from(notes)
      .where(
        and(
          eq(notes.mode, NoteMode.Notebook),
          projectMembership(input.project),
          before === undefined
            ? undefined
            : or(
                lt(notes.updated_at, before.updatedAt),
                and(eq(notes.updated_at, before.updatedAt), lt(notes.id, before.id))
              )
        )
      )
      .orderBy(desc(notes.updated_at), desc(notes.id))
      .limit(limit + 1)
      .all();

    if (rows.length === 0) return { items: [], next: null };

    const visible = rows.slice(0, limit);
    const links = await tx.orm
      .select()
      .from(project_notes)
      .where(
        inArray(
          project_notes.note_id,
          visible.map((row) => row.id)
        )
      )
      .all();
    const projectsByNote = new Map<NoteId, ProjectId[]>();

    for (const link of links) {
      const projectIds = projectsByNote.get(link.note_id) ?? [];

      projectIds.push(link.project_id);
      projectsByNote.set(link.note_id, projectIds);
    }

    const items = visible.map((row) => this.present(row, projectsByNote.get(row.id) ?? []));
    const last = items.at(-1);

    return {
      items,
      next: rows.length > limit && last ? { updatedAt: last.updatedAt, id: last.id } : null
    };
  }

  async findNotebookByTitle(
    tx: Transaction,
    title: string,
    project: ProjectId | null
  ): Promise<Note | null> {
    const row = await tx.orm
      .select()
      .from(notes)
      .where(
        and(
          eq(notes.title, title),
          eq(notes.mode, NoteMode.Notebook),
          isNull(notes.archived_at),
          projectMembership(project)
        )
      )
      .orderBy(asc(notes.id))
      .limit(1)
      .get();

    return row ? await this.presentRow(tx, row) : null;
  }

  /** An untouched provisional notebook that a new untitled note may take over. */
  async reusableDraft(tx: Transaction): Promise<NoteRow | undefined> {
    return tx.orm
      .select()
      .from(notes)
      .where(
        and(
          eq(notes.title_source, 'provisional'),
          isNull(notes.archived_at),
          eq(notes.mode, NoteMode.Notebook),
          sql`json_array_length(${notes.selection}) = 0`,
          sql`NOT EXISTS (SELECT 1 FROM ${messages} WHERE ${messages.note_id} = ${notes.id})`,
          sql`NOT EXISTS (SELECT 1 FROM ${recordings} WHERE ${recordings.note_id} = ${notes.id})`,
          sql`NOT EXISTS (SELECT 1 FROM ${note_pages} WHERE ${note_pages.note_id} = ${notes.id})`,
          sql`NOT EXISTS (SELECT 1 FROM ${note_run_contexts} WHERE ${note_run_contexts.note_id} = ${notes.id})`,
          sql`NOT EXISTS (SELECT 1 FROM ${note_deletions} WHERE ${note_deletions.note_id} = ${notes.id})`
        )
      )
      .orderBy(desc(notes.id))
      .get();
  }

  async setProject(tx: Transaction, id: NoteId, project: ProjectId | undefined): Promise<void> {
    await tx.orm.delete(project_notes).where(eq(project_notes.note_id, id)).run();

    if (project !== undefined)
      await tx.orm.insert(project_notes).values({ project_id: project, note_id: id }).run();
  }

  async retitle(tx: Transaction, id: NoteId, title: string, timestamp: bigint): Promise<Note> {
    const row = await tx.orm
      .update(notes)
      .set({ title, updated_at: timestamp })
      .where(eq(notes.id, id))
      .returning()
      .get();

    return this.required(row ? await this.presentRow(tx, row) : null);
  }

  async insert(
    tx: Transaction,
    input: { title: string; titleSource: 'user' | 'provisional'; mode: NoteMode },
    timestamp: bigint
  ): Promise<NoteRow> {
    return tx.orm
      .insert(notes)
      .values({
        title: input.title,
        title_source: input.titleSource,
        mode: input.mode,
        created_at: timestamp,
        updated_at: timestamp
      })
      .returning()
      .get();
  }

  async presentRow(tx: Transaction, row: NoteRow): Promise<Note> {
    const projectIds = (
      await tx.orm
        .select({ id: project_notes.project_id })
        .from(project_notes)
        .where(eq(project_notes.note_id, row.id))
        .all()
    ).map((link) => link.id);

    return this.present(row, projectIds);
  }

  async rename(tx: Transaction, id: NoteId, title: string, timestamp: bigint): Promise<Note> {
    const row = await tx.orm
      .update(notes)
      .set({
        title,
        title_source: 'user',
        context_revision: sql`${notes.context_revision} + 1`,
        updated_at: timestamp
      })
      .where(eq(notes.id, id))
      .returning()
      .get();

    return this.required(row ? await this.presentRow(tx, row) : null);
  }

  async touch(tx: Transaction, id: NoteId, timestamp: bigint): Promise<void> {
    await tx.orm
      .update(notes)
      .set({ updated_at: timestamp, context_revision: sql`${notes.context_revision} + 1` })
      .where(eq(notes.id, id))
      .run();
  }

  async message(tx: Transaction, id: MessageId): Promise<ChatMessage | null> {
    const m = await tx.orm.select().from(messages).where(eq(messages.id, id)).get();

    if (!m) return null;

    const sectionTitle =
      m.active_version_id === null
        ? undefined
        : await tx.orm
            .select()
            .from(message_section_titles)
            .where(eq(message_section_titles.version_id, m.active_version_id))
            .get();
    const question = await this.question(tx, m);

    return {
      ...(question ? { question } : {}),
      ...(sectionTitle
        ? { sectionTitle: { versionId: sectionTitle.version_id, title: sectionTitle.title } }
        : {}),
      id: m.id,
      noteId: m.note_id,
      role: m.role,
      threadRoot: m.thread_root,
      replyTo: m.reply_to,
      activeVersionId: m.active_version_id,
      recordingId: m.recording_id,
      recordingMs: m.recording_ms,
      recordedIn: m.recorded_in,
      captureKey: m.capture_key,
      format: m.format,
      description: m.description,
      createdAt: m.created_at,
      versions: (
        await tx.orm
          .select()
          .from(message_versions)
          .where(eq(message_versions.message_id, id))
          .orderBy(asc(message_versions.number), asc(message_versions.id))
          .all()
      ).map((v, index) => ({
        id: v.id,
        number: BigInt(index + 1),
        origin: v.origin,
        status: v.status,
        ...(v.status === 'failed' && v.generation_request_id !== null
          ? { generationRequestId: v.generation_request_id }
          : {}),
        text: v.text,
        basedOn: v.based_on,
        instruction: v.instruction,
        createdAt: v.created_at
      })),
      parts: (
        await tx.orm
          .select()
          .from(message_parts)
          .where(
            and(
              eq(message_parts.message_id, id),
              sql`NOT EXISTS (SELECT 1 FROM note_sources archived_source
              WHERE archived_source.note_id=${m.note_id}
              AND archived_source.source_id=${message_parts.source_id}
              AND archived_source.archived_at IS NOT NULL)`
            )
          )
          .orderBy(asc(message_parts.ordinal))
          .all()
      ).map((p) => ({
        id: p.id,
        sourceId: p.source_id,
        sourceName: p.source_name,
        sourceKind: p.source_kind
      })),
      citations: m.active_version_id === null ? [] : await this.citations(tx, m.active_version_id)
    };
  }

  private async question(tx: Transaction, m: typeof messages.$inferSelect) {
    if (!m.question_kind || !m.question_origin || !m.question_version_id) return undefined;

    const answer = await tx.orm
      .select({
        answerMessageId: note_question_answers.answer_message_id,
        answerVersionId: note_question_answers.answer_version_id,
        answerRequestId: note_question_answers.request_id,
        archivedAt: messages.archived_at
      })
      .from(note_question_answers)
      .leftJoin(messages, eq(messages.id, note_question_answers.answer_message_id))
      .where(eq(note_question_answers.version_id, m.question_version_id))
      .get();
    const question = {
      kind: m.question_kind,
      origin: m.question_origin,
      versionId: m.question_version_id
    };

    if (!answer) return { ...question, answerArchived: false };

    const { archivedAt, ...receipt } = answer;

    return { ...question, ...receipt, answerArchived: archivedAt !== null };
  }

  async citations(tx: Transaction, versionId: VersionId): Promise<MessageCitation[]> {
    return (
      await tx.orm
        .select()
        .from(citations)
        .where(eq(citations.version_id, versionId))
        .orderBy(asc(citations.marker))
        .all()
    ).map(citation);
  }

  /** Message ids of one thread page, oldest first. */
  async threadIds(
    tx: Transaction,
    input: { noteId: NoteId; threadRoot?: PartId; limit: number; before?: MessageId }
  ): Promise<MessageId[]> {
    return (
      await tx.orm
        .select({ id: messages.id })
        .from(messages)
        .where(
          and(
            eq(messages.note_id, input.noteId),
            activeMessageCondition(),
            input.threadRoot === undefined
              ? isNull(messages.thread_root)
              : eq(messages.thread_root, input.threadRoot),
            input.before === undefined ? undefined : lt(messages.id, input.before)
          )
        )
        .orderBy(desc(messages.id))
        .limit(input.limit)
        .all()
    )
      .reverse()
      .map((row) => row.id);
  }

  /** A thread root is a visible attachment of a top-level message in the same note. */
  async isThreadRoot(tx: Transaction, noteId: NoteId, threadRoot: PartId): Promise<boolean> {
    const root = await tx.orm
      .select({
        noteId: messages.note_id,
        threadRoot: messages.thread_root,
        archivedAt: messages.archived_at,
        sourceArchived: sql<number>`EXISTS (SELECT 1 FROM note_sources a WHERE a.note_id=${messages.note_id} AND a.source_id=${message_parts.source_id} AND a.archived_at IS NOT NULL)`
      })
      .from(message_parts)
      .innerJoin(messages, eq(messages.id, message_parts.message_id))
      .where(eq(message_parts.id, threadRoot))
      .get();

    return (
      root !== undefined &&
      root.noteId === noteId &&
      root.threadRoot === null &&
      root.archivedAt === null &&
      !root.sourceArchived
    );
  }

  async capturedMessage(
    tx: Transaction,
    noteId: NoteId,
    captureKey: string
  ): Promise<MessageId | null> {
    return (
      (
        await tx.orm
          .select({ id: messages.id })
          .from(messages)
          .where(and(eq(messages.note_id, noteId), eq(messages.capture_key, captureKey)))
          .get()
      )?.id ?? null
    );
  }

  async attachment(tx: Transaction, id: SourceId) {
    return tx.orm
      .select({ id: sources.id, name: sources.name, kind: sources.kind })
      .from(sources)
      .where(eq(sources.id, id))
      .get();
  }

  async insertMessage(tx: Transaction, values: typeof messages.$inferInsert): Promise<MessageId> {
    return (await tx.orm.insert(messages).values(values).returning({ id: messages.id }).get()).id;
  }

  /** Inserts a version and makes it the message's active version. */
  async insertSelectedVersion(tx: Transaction, values: VersionInsert): Promise<VersionId> {
    const version = await tx.orm
      .insert(message_versions)
      .values(values)
      .returning({ id: message_versions.id })
      .get();

    await tx.orm
      .update(messages)
      .set({ active_version_id: version.id })
      .where(eq(messages.id, values.message_id))
      .run();

    return version.id;
  }

  async insertVersion(tx: Transaction, values: VersionInsert): Promise<VersionId> {
    return (
      await tx.orm
        .insert(message_versions)
        .values(values)
        .returning({ id: message_versions.id })
        .get()
    ).id;
  }

  async insertPart(
    tx: Transaction,
    values: {
      messageId: MessageId;
      ordinal: number;
      source: { id: SourceId; name: string; kind: typeof sources.$inferSelect.kind };
    }
  ): Promise<void> {
    await tx.orm
      .insert(message_parts)
      .values({
        message_id: values.messageId,
        ordinal: BigInt(values.ordinal),
        source_id: values.source.id,
        source_name: values.source.name,
        source_kind: values.source.kind
      })
      .run();
  }

  /** Copies citations onto `versionId`, numbered from 1 in the given order. */
  async copyCitations(
    tx: Transaction,
    versionId: VersionId,
    kept: readonly MessageCitation[]
  ): Promise<void> {
    for (const [index, value] of kept.entries())
      await tx.orm
        .insert(citations)
        .values({
          version_id: versionId,
          marker: BigInt(index + 1),
          source_id: value.sourceId,
          authored_version_id: value.input?.kind === 'page' ? value.input.versionId : null,
          source_revision: value.input?.kind === 'source' ? value.input.revision : null,
          document_id: value.documentId ?? null,
          block_id: value.blockId ?? null,
          range_start: value.rangeStart == null ? null : BigInt(value.rangeStart),
          range_end: value.rangeEnd == null ? null : BigInt(value.rangeEnd),
          source_name: value.sourceName,
          anchor: JSON.stringify(value.anchor),
          quote: value.quote
        })
        .run();
  }

  async updateMessage(
    tx: Transaction,
    id: MessageId,
    values: Partial<typeof messages.$inferInsert>
  ): Promise<void> {
    await tx.orm.update(messages).set(values).where(eq(messages.id, id)).run();
  }

  async deleteVersion(tx: Transaction, messageId: MessageId, versionId: VersionId): Promise<void> {
    await tx.orm
      .delete(message_versions)
      .where(and(eq(message_versions.id, versionId), eq(message_versions.message_id, messageId)))
      .run();
  }

  async deleteMessage(tx: Transaction, id: MessageId): Promise<void> {
    await tx.orm.delete(messages).where(eq(messages.id, id)).run();
  }

  async latestVersionNumber(tx: Transaction, messageId: MessageId): Promise<bigint> {
    return (
      (
        await tx.orm
          .select({ number: message_versions.number })
          .from(message_versions)
          .where(eq(message_versions.message_id, messageId))
          .orderBy(desc(message_versions.number), desc(message_versions.id))
          .limit(1)
          .get()
      )?.number ?? 0n
    );
  }

  /** The note's visible top-level authored text, joined into one body. */
  async notebookBodyFallback(tx: Transaction, noteId: NoteId): Promise<string> {
    return (
      await selectedMessages(tx)
        .where(
          and(
            eq(messages.note_id, noteId),
            eq(messages.role, 'user'),
            activeMessageCondition(),
            isNull(messages.thread_root),
            eq(message_versions.status, 'complete')
          )
        )
        .orderBy(asc(messages.id))
        .all()
    )
      .map(({ version }) => version?.text ?? '')
      .filter((text) => text.trim())
      .join('\n\n');
  }

  async archivedItems(tx: Transaction, noteId: NoteId): Promise<ArchivedNoteItem[]> {
    const archivedMessages = (
      await tx.orm
        .select({ message: messages, text: message_versions.text })
        .from(messages)
        .leftJoin(message_versions, eq(message_versions.id, messages.active_version_id))
        .where(and(eq(messages.note_id, noteId), isNotNull(messages.archived_at)))
        .orderBy(desc(messages.archived_at), desc(messages.id))
        .all()
    ).map(({ message, text }): ArchivedNoteItem => ({
      target: { kind: 'message', id: message.id },
      name: message.description ?? text?.slice(0, 120) ?? '',
      archivedAt: message.archived_at!
    }));
    const archivedPages = (
      await tx.orm
        .select({ link: note_pages, name: pages.title })
        .from(note_pages)
        .innerJoin(pages, eq(pages.id, note_pages.page_id))
        .where(
          and(
            eq(note_pages.note_id, noteId),
            isNotNull(note_pages.archived_at),
            sql`NOT EXISTS (SELECT 1 FROM ${page_deletions} d WHERE d.page_id=${note_pages.page_id})`
          )
        )
        .orderBy(desc(note_pages.archived_at), desc(note_pages.page_id))
        .all()
    ).map(({ link, name }): ArchivedNoteItem => ({
      target: { kind: 'page', id: link.page_id },
      name,
      archivedAt: link.archived_at!
    }));
    const archivedSources = (
      await tx.orm
        .select({ link: note_sources, name: sources.name })
        .from(note_sources)
        .innerJoin(sources, eq(sources.id, note_sources.source_id))
        .where(and(eq(note_sources.note_id, noteId), isNotNull(note_sources.archived_at)))
        .orderBy(desc(note_sources.archived_at), desc(note_sources.source_id))
        .all()
    ).map(({ link, name }): ArchivedNoteItem => ({
      target: { kind: 'source', id: link.source_id },
      name,
      archivedAt: link.archived_at!
    }));

    return [...archivedMessages, ...archivedPages, ...archivedSources].sort((a, b) =>
      a.archivedAt > b.archivedAt ? -1 : a.archivedAt < b.archivedAt ? 1 : 0
    );
  }

  async setMessageArchived(
    tx: Transaction,
    noteId: NoteId,
    id: MessageId,
    archivedAt: bigint | null
  ): Promise<boolean> {
    return (
      (
        await tx.orm
          .update(messages)
          .set({ archived_at: archivedAt })
          .where(and(eq(messages.id, id), eq(messages.note_id, noteId)))
          .run()
      ).changes !== 0
    );
  }

  /** Archiving changes what the note's context and selection may refer to. */
  async bumpArchiveRevisions(tx: Transaction, noteId: NoteId, timestamp: bigint): Promise<void> {
    await tx.orm
      .update(notes)
      .set({
        context_revision: sql`${notes.context_revision} + 1`,
        selection_revision: sql`${notes.selection_revision} + 1`,
        updated_at: timestamp
      })
      .where(eq(notes.id, noteId))
      .run();
  }

  async selection(tx: Transaction, noteId: NoteId): Promise<NoteSelection | null> {
    const row = await tx.orm
      .select({ revision: notes.selection_revision, selection: notes.selection })
      .from(notes)
      .where(eq(notes.id, noteId))
      .get();

    return row
      ? {
          revision: row.revision,
          targets: parseStored(selectionTargetsSchema, row.selection)
        }
      : null;
  }

  async updateSelection(tx: Transaction, noteId: NoteId, value: NoteSelection): Promise<void> {
    await tx.orm
      .update(notes)
      .set({ selection_revision: value.revision, selection: stringify(value.targets) })
      .where(eq(notes.id, noteId))
      .run();
  }

  async deletion(tx: Transaction, noteId: NoteId): Promise<NoteDeletion | null> {
    const row = await tx.orm
      .select()
      .from(note_deletions)
      .where(eq(note_deletions.note_id, noteId))
      .get();

    return row
      ? {
          noteId,
          operationId: row.operation_id,
          status: row.status,
          errorKind: row.error_kind === null ? null : errorKindSchema.parse(row.error_kind),
          attempt: Number(row.attempt),
          completedAt: row.completed_at
        }
      : null;
  }

  async acceptDeletion(
    tx: Transaction,
    noteId: NoteId,
    operationId: string,
    timestamp: bigint
  ): Promise<void> {
    await tx.orm
      .insert(note_deletions)
      .values({
        note_id: noteId,
        operation_id: operationId,
        status: 'pending',
        created_at: timestamp
      })
      .run();
  }

  async updateDeletion(
    tx: Transaction,
    noteId: NoteId,
    values: Partial<typeof note_deletions.$inferInsert>
  ): Promise<void> {
    await tx.orm.update(note_deletions).set(values).where(eq(note_deletions.note_id, noteId)).run();
  }

  /** Captured run contexts and workflow correlations that belong to the note. */
  async deletionOwnership(
    tx: Transaction,
    noteId: NoteId
  ): Promise<{ contextIds: string[]; correlations: string[] }> {
    const contextId = sql`${note_run_contexts}.${sql.identifier(note_run_contexts.request_id.name)}`;
    const contexts = await tx.orm
      .select({
        id: note_run_contexts.request_id,
        retained: sql`EXISTS (
          SELECT 1 FROM material_evidence_inputs i
          LEFT JOIN material_generation_requests r ON r.id=i.request_id
          WHERE i.note_context_id=${contextId} AND (i.version_id IS NOT NULL OR r.cancelled=0)
        ) OR EXISTS (
          SELECT 1 FROM learning_practice_inputs i
          JOIN learning_practice_slots p ON p.id=i.slot_id
          JOIN learning_practice_controls c ON c.project_id=p.project_id AND c.epoch=p.epoch
          WHERE i.note_context_id=${contextId} AND p.status IN ('pending','ready') AND c.enabled=1
        ) OR EXISTS (
          SELECT 1 FROM page_transform_requests r JOIN json_each(r.request, '$.studyNotes.inputs') j
          WHERE r.cancelled=0 AND r.result_version_id IS NULL AND json_extract(j.value, '$.kind')='note'
            AND json_extract(j.value, '$.contextId')=${contextId}
        )`.mapWith(Boolean)
      })
      .from(note_run_contexts)
      .where(
        or(
          eq(note_run_contexts.note_id, noteId),
          sql`EXISTS (SELECT 1 FROM json_each(${note_run_contexts.snapshot}, '$.additionalNoteIds') j WHERE j.value = ${String(noteId)})`
        )
      )
      .all();

    if (contexts.some(({ retained }) => retained))
      throw featureErrors.invalidInput('Practice retains note evidence', {
        resource: 'note_practice_evidence'
      });

    const contextIds = contexts.map(({ id }) => id);

    const events = (
      await tx.orm
        .select({ correlationId: workflowEvents.correlationId })
        .from(workflowEvents)
        .where(sql`json_extract(${workflowEvents.payload}, '$.noteId') = ${String(noteId)}`)
        .all()
    ).map((row) => row.correlationId);

    return { contextIds, correlations: [...new Set([...contextIds, ...events])] };
  }

  async retainCorrelations(
    tx: Transaction,
    noteId: NoteId,
    correlations: readonly string[]
  ): Promise<void> {
    for (const id of correlations)
      await tx.orm
        .insert(note_deletion_correlations)
        .values({ correlation_id: id, note_id: noteId })
        .onConflictDoNothing()
        .run();
  }

  async deletionCorrelations(tx: Transaction, noteId: NoteId): Promise<string[]> {
    return (
      await tx.orm
        .select({ id: note_deletion_correlations.correlation_id })
        .from(note_deletion_correlations)
        .where(eq(note_deletion_correlations.note_id, noteId))
        .all()
    ).map((row) => row.id);
  }

  /** Records captured intents as retired by deletion and removes their captured context. */
  async retireCaptures(tx: Transaction, contextIds: readonly string[]): Promise<void> {
    for (const id of contextIds) {
      await tx.orm
        .insert(note_retired_intents)
        .select(
          tx.orm
            .select({
              note_id: note_run_contexts.note_id,
              intent_key: note_run_contexts.intent_key,
              request_id: note_run_contexts.request_id,
              reason: sql<'note_deleted'>`${'note_deleted'}`.as('reason')
            })
            .from(note_run_contexts)
            .where(eq(note_run_contexts.request_id, id))
        )
        .onConflictDoNothing()
        .run();

      await tx.orm.delete(note_run_contexts).where(eq(note_run_contexts.request_id, id)).run();
    }
  }

  async removeNote(tx: Transaction, id: NoteId): Promise<void> {
    await tx.orm.delete(notes).where(eq(notes.id, id)).run();
  }
}
