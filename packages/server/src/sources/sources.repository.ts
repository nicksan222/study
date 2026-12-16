import { Injectable } from '@nestjs/common';
import { CryptoHasher } from 'bun';

import type { Transaction } from '#core/database/database.service';
import {
  and,
  asc,
  blocks,
  content_snapshots,
  desc,
  eq,
  gt,
  inArray,
  isNull,
  lt,
  note_deletions,
  note_sources,
  notes,
  or,
  pageById,
  project_notes,
  project_sources,
  projects,
  source_blobs,
  source_extraction_revisions,
  source_processing,
  source_recording_imports,
  source_snapshots,
  sources,
  sql,
  workflowEvents
} from '#core/database/index';

import type { ContentSnapshotId, NoteId, ProjectId, SourceId } from '../api/ids.ts';
import type {
  ExactExtractionInput,
  ExtractionHistoryInput,
  RevisionExportInput
} from './dto/extraction-inputs.dto.ts';
import type { NoteSourcesInput } from './dto/list-note-sources.dto.ts';
import type { CountSourcesInput, SourcePageInput } from './dto/list-sources.dto.ts';
import { blockSchema, documentSchema, hasTextualContent } from './entities/document.entity.ts';
import type { Anchor, Block, Document } from './entities/document.entity.ts';
import type {
  ExactExtraction,
  ExtractionIdentity,
  ExtractionPage,
  RevisionExport
} from './entities/extraction.entity.ts';
import type { NoteSource, SourceLink } from './entities/note-source.entity.ts';
import type { SourceProcessing, SourceProcessingJob } from './entities/source-processing.entity.ts';
import type { Source } from './entities/source.entity.ts';
import * as featureErrors from './errors.ts';
import type {
  NewSource,
  SourceReplacement,
  SourcePublication,
  RecordingReceipt,
  RecordingReceiptInput,
  SourceRow
} from './sources.repository.types.ts';
import { decodeBlockContent, encodeBlockContent } from './support/document.shared.ts';
import { MAX_SOURCE_BYTES, uploadedSourceOrigins } from './support/sniff.shared.ts';

export function sha256(value: Uint8Array): Uint8Array {
  return new CryptoHasher('sha256').update(value).digest() as Uint8Array;
}

export function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;

  for (let index = 0; index < left.byteLength; index++)
    if (left[index] !== right[index]) return false;

  return true;
}

function storedBlock(row: typeof blocks.$inferSelect): Block {
  return blockSchema.parse({
    id: row.editing_id,
    kind: row.kind,
    content: decodeBlockContent(row.content),
    text: row.text,
    anchor: JSON.parse(row.anchor)
  });
}

function uploadedFor(project: ProjectId | null | undefined) {
  if (project === undefined) return {};

  return {
    origin: { in: [...uploadedSourceOrigins] },
    ...(project === null ? {} : inProject(project))
  };
}

function inProject(projectId: ProjectId) {
  return { OR: [{ project_id: projectId }, { projectLinks: { project_id: projectId } }] };
}

const projectName = { project: { columns: { name: true } } } as const;

function sourceRow(row: SourceRow): Source {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    mime: row.mime,
    origin: row.origin,
    projectId: row.project_id,
    projectName: row.project?.name ?? null,
    sizeBytes: row.size_bytes,
    sha256: new Uint8Array(row.sha256),
    uri: row.uri,
    createdAt: row.created_at
  };
}

/** Source rows, originals, processing heads and extractions; every method runs inside the caller's transaction. */
@Injectable()
export class SourcesRepository {
  async find(tx: Transaction, id: SourceId): Promise<Source | null> {
    const row = await tx.orm.query.sources.findFirst({ where: { id }, with: projectName });

    return row ? sourceRow(row) : null;
  }

  async require(tx: Transaction, id: SourceId): Promise<Source> {
    const source = await this.find(tx, id);

    if (!source) throw featureErrors.sourceRowNotFound();

    return source;
  }

  async list(tx: Transaction, input: SourcePageInput) {
    const { before, nameContains, projectId } = input;
    const rows = (
      await tx.orm.query.sources.findMany({
        with: projectName,
        where: {
          ...uploadedFor(input.uploadedFor),
          ...(nameContains
            ? {
                RAW: (source: typeof sources) =>
                  sql`instr(lower(${source.name}), lower(${nameContains})) > 0`
              }
            : {}),
          ...(before === undefined ? {} : { id: { lt: before } }),
          ...(projectId === undefined ? {} : { project_id: projectId })
        },
        orderBy: { id: 'desc' },
        limit: input.limit + 1
      })
    )

      .map(sourceRow);

    return pageById(rows, input.limit);
  }

  async count(tx: Transaction, input: CountSourcesInput): Promise<bigint> {
    return (
      (
        await tx.orm
          .select({ count: sql<bigint>`count(*)` })
          .from(sources)
          .where(eq(sources.project_id, input.projectId))
          .get()
      )?.count ?? 0n
    );
  }

  async belongsToProject(tx: Transaction, id: SourceId, projectId: ProjectId): Promise<boolean> {
    return (
      (await tx.orm.query.sources.findFirst({
        columns: { id: true },
        where: { id, ...inProject(projectId) }
      })) !== undefined
    );
  }

  async projectExists(tx: Transaction, id: ProjectId): Promise<boolean> {
    return (
      (await tx.orm.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get()) !==
      undefined
    );
  }

  async processing(tx: Transaction, id: SourceId): Promise<SourceProcessing | null> {
    const row = await tx.orm
      .select()
      .from(source_processing)
      .where(eq(source_processing.source_id, id))
      .get();

    return row
      ? {
          sourceId: id,
          revision: Number(row.revision),
          requestId: row.request_id,
          documentId: row.document_id
        }
      : null;
  }

  async requireProcessing(tx: Transaction, id: SourceId): Promise<SourceProcessing> {
    const state = await this.processing(tx, id);

    if (!state) throw featureErrors.sourceProcessingNotFound();

    return state;
  }

  /** The processing head at `expectedRevision`, and at `requestId` when given. */
  async checkProcessing(
    tx: Transaction,
    id: SourceId,
    expectedRevision: number,
    requestId?: string
  ): Promise<SourceProcessing> {
    const current = await this.requireProcessing(tx, id);

    if (
      current.revision !== expectedRevision ||
      (requestId !== undefined && current.requestId !== requestId)
    )
      throw featureErrors.invalidInput('source processing is stale');

    return current;
  }

  async publishedRequest(tx: Transaction, id: SourceId): Promise<string | null> {
    return (
      (
        await tx.orm
          .select({ requestId: source_processing.published_request_id })
          .from(source_processing)
          .where(eq(source_processing.source_id, id))
          .get()
      )?.requestId ?? null
    );
  }

  async processingJob(tx: Transaction, id: SourceId): Promise<SourceProcessingJob> {
    const row = await tx.orm
      .select()
      .from(source_processing)
      .where(eq(source_processing.source_id, id))
      .get();

    if (!row) throw featureErrors.sourceProcessingUnavailable();

    const request = await tx.orm
      .select({ time: workflowEvents.createdAt })
      .from(workflowEvents)
      .where(
        and(
          eq(workflowEvents.correlationId, row.request_id),
          eq(workflowEvents.inputVersion, Number(row.revision)),
          inArray(workflowEvents.type, ['SourceProcessingRequested', 'SourceCorrectionRequested'])
        )
      )
      .get();

    return {
      sourceId: id,
      revision: Number(row.revision),
      requestId: row.request_id,
      documentId: row.document_id,
      publishedRequestId: row.published_request_id,
      requestedAtMs: request ? Number(request.time) : null
    };
  }

  async eventExists(tx: Transaction, eventId: string): Promise<boolean> {
    return (
      (await tx.orm
        .select({ id: workflowEvents.eventId })
        .from(workflowEvents)
        .where(eq(workflowEvents.eventId, eventId))
        .get()) !== undefined
    );
  }

  async create(tx: Transaction, input: NewSource, createdAt: bigint): Promise<Source> {
    const bytes = this.checkedBytes(input.bytes);
    const name = input.name.trim();

    if (!name) throw featureErrors.invalidInput('a source needs a name');

    const { id } = await tx.orm
      .insert(sources)
      .values({
        name,
        kind: input.kind,
        mime: input.mime,
        origin: input.origin,
        project_id: input.projectId,
        uri: input.uri,
        size_bytes: BigInt(bytes.byteLength),
        sha256: sha256(bytes),
        created_at: createdAt
      })
      .returning({ id: sources.id })
      .get();

    await tx.orm.insert(source_blobs).values({ source_id: id, bytes: bytes }).run();
    await tx.orm
      .insert(source_processing)
      .values({ source_id: id, revision: 1n, request_id: input.requestId })
      .run();
    await tx.orm
      .insert(source_snapshots)
      .values({
        source_id: id,
        revision: 1n,
        bytes: bytes,
        kind: input.kind,
        mime: input.mime,
        uri: input.uri
      })
      .run();

    return this.require(tx, id);
  }

  async replace(tx: Transaction, input: SourceReplacement): Promise<SourceProcessing> {
    await this.checkProcessing(tx, input.id, input.expectedRevision);
    const bytes = this.checkedBytes(input.bytes);

    if (
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision >= Number.MAX_SAFE_INTEGER
    )
      throw featureErrors.invalidInput('source revision cannot be incremented');

    const name = input.name.trim();

    if (!name) throw featureErrors.invalidInput('a source needs a name');

    const next = BigInt(input.expectedRevision) + 1n;

    await tx.orm
      .update(sources)
      .set({
        name,
        kind: input.kind,
        mime: input.mime,
        size_bytes: BigInt(bytes.byteLength),
        sha256: sha256(bytes)
      })
      .where(eq(sources.id, input.id))
      .run();
    await tx.orm
      .update(source_blobs)
      .set({ bytes: bytes })
      .where(eq(source_blobs.source_id, input.id))
      .run();
    const updated = await this.require(tx, input.id);

    await tx.orm
      .insert(source_snapshots)
      .values({
        source_id: input.id,
        revision: next,
        bytes: bytes,
        kind: updated.kind,
        mime: updated.mime,
        uri: updated.uri
      })
      .run();
    await tx.orm
      .update(source_processing)
      .set({ revision: next, request_id: input.requestId })
      .where(eq(source_processing.source_id, input.id))
      .run();

    return this.requireProcessing(tx, input.id);
  }

  async setRequest(tx: Transaction, id: SourceId, requestId: string): Promise<void> {
    await tx.orm
      .update(source_processing)
      .set({ request_id: requestId })
      .where(eq(source_processing.source_id, id))
      .run();
  }

  async setProject(tx: Transaction, id: SourceId, projectId: ProjectId | null): Promise<void> {
    await tx.orm.update(sources).set({ project_id: projectId }).where(eq(sources.id, id)).run();
  }

  async blockText(
    tx: Transaction,
    documentId: ContentSnapshotId,
    ordinal: number
  ): Promise<string | null> {
    return (
      (
        await tx.orm
          .select({ text: blocks.text })
          .from(blocks)
          .where(and(eq(blocks.document_id, documentId), eq(blocks.ordinal, BigInt(ordinal))))
          .get()
      )?.text ?? null
    );
  }

  /** Stores `document` as the current extraction unless this request already published one. */
  async publish(
    tx: Transaction,
    input: SourcePublication,
    createdAt: bigint
  ): Promise<{ documentId: ContentSnapshotId; published: boolean }> {
    const current = await this.checkProcessing(
      tx,
      input.id,
      input.expectedRevision,
      input.requestId
    );

    // A step may retry after the document committed but before its result was journaled.
    if (
      current.documentId !== null &&
      (await this.publishedRequest(tx, input.id)) === input.requestId
    )
      return { documentId: current.documentId, published: false };

    const doc = input.document;

    if (!doc.blocks.some((block) => hasTextualContent(block.content)))
      throw featureErrors.invalidInput('Source extraction contains no readable content');

    for (const block of doc.blocks) {
      if (block.content.type !== 'image') continue;

      const asset = await tx.orm
        .select({ kind: source_snapshots.kind, mime: source_snapshots.mime })
        .from(source_snapshots)
        .where(
          and(
            eq(source_snapshots.source_id, block.content.sourceId),
            eq(source_snapshots.revision, BigInt(block.content.revision))
          )
        )
        .get();

      if (!asset || asset.kind !== 'image' || !asset.mime.toLowerCase().startsWith('image/'))
        throw featureErrors.invalidInput('Managed image revision is unavailable');
    }

    const { id } = await tx.orm
      .insert(content_snapshots)
      .values({
        source_id: input.id,
        extractor: doc.meta.extractor as typeof content_snapshots.$inferInsert.extractor,
        extractor_version: BigInt(doc.meta.extractorVersion),
        meta: JSON.stringify(doc.meta),
        created_at: createdAt
      })
      .returning({ id: content_snapshots.id })
      .get();

    for (const [ordinal, block] of doc.blocks.entries())
      await tx.orm
        .insert(blocks)
        .values({
          document_id: id,
          ordinal: BigInt(ordinal),
          kind: block.kind,
          text: block.text,
          editing_id: block.id,
          content: encodeBlockContent(block.content),
          anchor: JSON.stringify(block.anchor)
        })
        .run();

    await tx.orm
      .update(source_processing)
      .set({ document_id: id, published_request_id: input.requestId })
      .where(eq(source_processing.source_id, input.id))
      .run();

    return { documentId: id, published: true };
  }

  private async readDocument(tx: Transaction, row: { id: ContentSnapshotId; meta: string }) {
    const rows = (
      await tx.orm
        .select()
        .from(blocks)
        .where(eq(blocks.document_id, row.id))
        .orderBy(asc(blocks.ordinal))
        .all()
    ).map(storedBlock);

    return {
      id: row.id,
      document: documentSchema.parse({ meta: JSON.parse(row.meta), blocks: rows })
    };
  }

  async currentDocument(
    tx: Transaction,
    id: SourceId
  ): Promise<{ id: ContentSnapshotId; document: Document } | null> {
    const row = await tx.orm
      .select({ id: content_snapshots.id, meta: content_snapshots.meta })
      .from(source_processing)
      .innerJoin(content_snapshots, eq(content_snapshots.id, source_processing.document_id))
      .where(eq(source_processing.source_id, id))
      .get();

    return row ? await this.readDocument(tx, row) : null;
  }

  async historicalDocument(
    tx: Transaction,
    input: { id: ContentSnapshotId; sourceId: SourceId; projectId: ProjectId | null }
  ): Promise<{ id: ContentSnapshotId; document: Document } | null> {
    const row = await tx.orm
      .select({ id: content_snapshots.id, meta: content_snapshots.meta })
      .from(content_snapshots)
      .innerJoin(sources, eq(sources.id, content_snapshots.source_id))
      .where(
        and(
          eq(content_snapshots.id, input.id),
          eq(sources.id, input.sourceId),
          input.projectId === null
            ? isNull(sources.project_id)
            : eq(sources.project_id, input.projectId)
        )
      )
      .get();

    return row ? await this.readDocument(tx, row) : null;
  }

  async snapshot(tx: Transaction, id: SourceId, revision: number) {
    const row = await tx.orm
      .select()
      .from(source_snapshots)
      .where(
        and(eq(source_snapshots.source_id, id), eq(source_snapshots.revision, BigInt(revision)))
      )
      .get();

    return row
      ? {
          revision: Number(row.revision),
          bytes: row.bytes,
          kind: row.kind,
          mime: row.mime,
          uri: row.uri
        }
      : null;
  }

  async original(tx: Transaction, id: SourceId): Promise<Uint8Array<ArrayBuffer> | null> {
    const blob = await tx.orm
      .select()
      .from(source_blobs)
      .where(eq(source_blobs.source_id, id))
      .get();

    return blob ? new Uint8Array(blob.bytes) : null;
  }

  async recordingReceipt(tx: Transaction, requestId: string): Promise<RecordingReceipt | null> {
    const row = await tx.orm
      .select()
      .from(source_recording_imports)
      .where(eq(source_recording_imports.request_id, requestId))
      .get();

    return row ? { sourceId: row.source_id, hash: row.input_hash } : null;
  }

  async saveRecordingReceipt(tx: Transaction, input: RecordingReceiptInput): Promise<void> {
    await tx.orm
      .insert(source_recording_imports)
      .values({
        request_id: input.requestId,
        project_id: input.projectId,
        note_id: input.noteId,
        source_id: input.sourceId,
        input_hash: input.hash,
        duration_ms: BigInt(input.durationMs)
      })
      .run();
  }

  async noteExists(tx: Transaction, id: NoteId): Promise<boolean> {
    return (
      (await tx.orm.select({ id: notes.id }).from(notes).where(eq(notes.id, id)).get()) !==
      undefined
    );
  }

  async extraction(tx: Transaction, input: ExactExtractionInput): Promise<ExactExtraction> {
    const row = await tx.orm
      .select({ meta: content_snapshots.meta, name: sources.name })
      .from(source_extraction_revisions)
      .innerJoin(
        content_snapshots,
        eq(content_snapshots.id, source_extraction_revisions.snapshot_id)
      )
      .innerJoin(sources, eq(sources.id, source_extraction_revisions.source_id))
      .where(
        and(
          eq(source_extraction_revisions.source_id, input.sourceId),
          eq(source_extraction_revisions.revision, input.revision),
          eq(source_extraction_revisions.snapshot_id, input.snapshotId)
        )
      )
      .get();

    if (!row) throw featureErrors.missingSourceExtraction();

    const document = (await this.readDocument(tx, { id: input.snapshotId, meta: row.meta }))
      .document;

    return {
      sourceId: input.sourceId,
      revision: input.revision,
      snapshotId: input.snapshotId,
      name: row.name,
      document
    };
  }

  /** The published extraction of the current revision, or null while processing is pending. */
  async currentExtraction(tx: Transaction, id: SourceId): Promise<ExactExtraction | null> {
    const state = await tx.orm
      .select()
      .from(source_processing)
      .where(eq(source_processing.source_id, id))
      .get();

    if (!state) throw featureErrors.sourceUnavailable();

    if (state.request_id !== state.published_request_id || state.document_id === null) return null;

    return this.extraction(tx, {
      sourceId: id,
      revision: state.revision,
      snapshotId: state.document_id
    });
  }

  extractionHistoryQuery(tx: Transaction) {
    return tx.orm
      .select({
        sourceId: source_extraction_revisions.source_id,
        revision: source_extraction_revisions.revision,
        snapshotId: source_extraction_revisions.snapshot_id,
        createdAt: content_snapshots.created_at
      })
      .from(source_extraction_revisions)
      .innerJoin(
        content_snapshots,
        eq(content_snapshots.id, source_extraction_revisions.snapshot_id)
      );
  }

  async extractions(
    tx: Transaction,
    { sourceId, limit, before }: ExtractionHistoryInput
  ): Promise<ExtractionPage> {
    const rows: ExtractionIdentity[] = await this.extractionHistoryQuery(tx)
      .where(
        and(
          eq(source_extraction_revisions.source_id, sourceId),
          before === undefined
            ? undefined
            : or(
                lt(source_extraction_revisions.revision, before.revision),
                and(
                  eq(source_extraction_revisions.revision, before.revision),
                  lt(source_extraction_revisions.snapshot_id, before.snapshotId)
                )
              )
        )
      )
      .orderBy(
        desc(source_extraction_revisions.revision),
        desc(source_extraction_revisions.snapshot_id)
      )
      .limit(limit + 1)
      .all();
    const items = rows.slice(0, limit);
    const last = items.at(-1);

    return {
      items,
      next:
        rows.length > limit && last
          ? { revision: last.revision, snapshotId: last.snapshotId }
          : null
    };
  }

  async revisionExport(tx: Transaction, input: RevisionExportInput): Promise<RevisionExport> {
    const row = await tx.orm
      .select({
        // Only the current revision keeps its filename; earlier bytes get a neutral one.
        name: sql<string>`CASE WHEN ${source_snapshots.revision}=(SELECT revision FROM source_processing WHERE source_id=${input.sourceId}) THEN ${sources.name} ELSE ${`source-${input.sourceId}-revision-${input.revision}`} END`,
        mime: source_snapshots.mime,
        bytes: source_snapshots.bytes
      })
      .from(source_snapshots)
      .innerJoin(sources, eq(sources.id, source_snapshots.source_id))
      .where(
        and(
          eq(source_snapshots.source_id, input.sourceId),
          eq(source_snapshots.revision, input.revision)
        )
      )
      .get();

    if (!row) throw featureErrors.missingOriginalSourceRevision();

    return { ...input, name: row.name, mime: row.mime, bytes: new Uint8Array(row.bytes) };
  }

  private async assertNote(tx: Transaction, noteId: NoteId): Promise<void> {
    if (
      !(await this.noteExists(tx, noteId)) ||
      (await tx.orm.select().from(note_deletions).where(eq(note_deletions.note_id, noteId)).get())
    )
      throw featureErrors.noteUnavailable();
  }

  async noteSources(tx: Transaction, input: NoteSourcesInput): Promise<NoteSource[]> {
    await this.assertNote(tx, input.noteId);

    const sourceWithRevisions = {
      id: sources.id,
      name: sources.name,
      kind: sources.kind,
      revision: source_processing.revision,
      snapshotId: source_processing.document_id,
      position: note_sources.position,
      requestId: source_processing.request_id,
      publishedRequestId: source_processing.published_request_id
    };

    return (
      await tx.orm
        .select(sourceWithRevisions)
        .from(note_sources)
        .innerJoin(sources, eq(sources.id, note_sources.source_id))
        .innerJoin(source_processing, eq(source_processing.source_id, sources.id))
        .where(
          and(
            eq(note_sources.note_id, input.noteId),
            isNull(note_sources.archived_at),
            input.afterPosition === undefined
              ? undefined
              : gt(note_sources.position, input.afterPosition)
          )
        )
        .orderBy(asc(note_sources.position))
        .limit(input.limit)
        .all()
    ).map(({ publishedRequestId, requestId, ...row }) => ({
      ...row,
      snapshotId: publishedRequestId === requestId ? row.snapshotId : null,
      pending: requestId !== publishedRequestId
    }));
  }

  /** Whether the note has the source attached and not archived. */
  async noteHasSource(tx: Transaction, { noteId, sourceId }: SourceLink): Promise<boolean> {
    await this.assertNote(tx, noteId);

    return (
      (await tx.orm
        .select({ id: note_sources.source_id })
        .from(note_sources)
        .where(
          and(
            eq(note_sources.note_id, noteId),
            eq(note_sources.source_id, sourceId),
            isNull(note_sources.archived_at)
          )
        )
        .get()) !== undefined
    );
  }

  async archiveNoteSource(
    tx: Transaction,
    input: SourceLink & { archivedAt: bigint | null }
  ): Promise<void> {
    const changed = await tx.orm
      .update(note_sources)
      .set({ archived_at: input.archivedAt })
      .where(
        and(eq(note_sources.source_id, input.sourceId), eq(note_sources.note_id, input.noteId))
      )
      .returning({ id: note_sources.source_id })
      .get();

    if (!changed) throw featureErrors.noteItemUnavailable();
  }

  async attach(tx: Transaction, input: SourceLink): Promise<void> {
    await this.assertNote(tx, input.noteId);
    const last = await tx.orm
      .select({ position: note_sources.position })
      .from(note_sources)
      .where(eq(note_sources.note_id, input.noteId))
      .orderBy(desc(note_sources.position))
      .get();

    await tx.orm
      .insert(note_sources)
      .values({
        note_id: input.noteId,
        source_id: input.sourceId,
        position: (last?.position ?? -1n) + 1n
      })
      .onConflictDoNothing()
      .run();
    await tx.orm
      .insert(project_sources)
      .select(
        tx.orm
          .select({
            project_id: project_notes.project_id,
            source_id: sql<SourceId>`${input.sourceId}`.as('source_id')
          })
          .from(project_notes)
          .where(eq(project_notes.note_id, input.noteId))
      )
      .onConflictDoNothing()
      .run();
  }

  async citationEvidence(
    tx: Transaction,
    input: {
      sourceId: SourceId;
      documentId: ContentSnapshotId;
      blockOrdinal: number;
      quote: string;
    }
  ): Promise<{ sourceName: string; blockId: string; anchor: Anchor } | null> {
    const row = await tx.orm
      .select({ name: sources.name, block: blocks })
      .from(content_snapshots)
      .innerJoin(sources, eq(sources.id, content_snapshots.source_id))
      .innerJoin(blocks, eq(blocks.document_id, content_snapshots.id))
      .where(
        and(
          eq(content_snapshots.id, input.documentId),
          eq(content_snapshots.source_id, input.sourceId),
          eq(blocks.ordinal, BigInt(input.blockOrdinal))
        )
      )
      .get();

    if (!row || !input.quote || !row.block.text.includes(input.quote)) return null;

    return {
      sourceName: row.name,
      blockId: row.block.editing_id,
      anchor: storedBlock(row.block).anchor
    };
  }

  private checkedBytes(value: Uint8Array): Uint8Array {
    if (!value.byteLength || value.byteLength > MAX_SOURCE_BYTES)
      throw featureErrors.invalidInput('source size is outside the allowed range');

    return value;
  }
}
