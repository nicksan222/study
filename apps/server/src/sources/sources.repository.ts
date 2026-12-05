import { Injectable } from '@nestjs/common';
import {
  blockSchema,
  contentSnapshotIdSchema,
  decodeBlockContent,
  documentSchema,
  encodeBlockContent,
  hasTextualContent,
  MAX_SOURCE_BYTES,
  sourceIdSchema,
  StudyError,
  uploadedSourceOrigins
} from '@study/contracts';
import type {
  Anchor,
  Block,
  ContentSnapshotId,
  CountSourcesInput,
  Document,
  ExactExtraction,
  ExactExtractionInput,
  ExtractionHistoryInput,
  ExtractionIdentity,
  ExtractionPage,
  NoteId,
  NoteSource,
  NoteSourcesInput,
  ProjectId,
  RevisionExport,
  RevisionExportInput,
  Source,
  SourceDeletionPreview,
  SourceHistoryInput,
  SourceHistoryPreview,
  SourceId,
  SourceKind,
  SourceLink,
  SourceOrigin,
  SourcePageInput,
  SourceProcessing,
  SourceProcessingJob
} from '@study/contracts';
import {
  and,
  asc,
  blocks,
  chunks,
  content_snapshots,
  desc,
  document_assets,
  eq,
  getTableColumns,
  gt,
  inArray,
  isNull,
  lt,
  note_deletions,
  note_sources,
  notes,
  or,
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
} from '@study/db';
import { CryptoHasher } from 'bun';

import type { Transaction } from '../core/database/database.service.ts';
import { impactToken } from '../core/database/impact-token.ts';

export interface NewSource {
  readonly name: string;
  readonly kind: SourceKind;
  readonly mime: string;
  readonly origin: SourceOrigin;
  readonly projectId: ProjectId | null;
  readonly uri: string | null;
  readonly bytes: Uint8Array;
  readonly requestId: string;
}

export interface SourceReplacement {
  readonly id: SourceId;
  readonly expectedRevision: number;
  readonly requestId: string;
  readonly bytes: Uint8Array;
  readonly name: string;
  readonly kind: SourceKind;
  readonly mime: string;
}

export interface SourcePublication {
  readonly id: SourceId;
  readonly expectedRevision: number;
  readonly requestId: string;
  readonly document: Document;
}

export interface RecordingReceipt {
  readonly sourceId: SourceId;
  readonly hash: Uint8Array;
}

export interface RecordingReceiptInput {
  readonly requestId: string;
  readonly projectId: ProjectId | null;
  readonly noteId: NoteId;
  readonly sourceId: SourceId;
  readonly hash: Uint8Array;
  readonly durationMs: number;
}

export type DeletionBlocker = SourceDeletionPreview['blockedBy'][number];

/** Correlations whose captures carry a source's content, used when retiring its history. */
export interface ExtractionCorrelations {
  readonly ids: string[];
  readonly inputIds: string[];
}

function sha256(value: Uint8Array | string): Uint8Array {
  return new CryptoHasher('sha256').update(value).digest() as Uint8Array;
}

export function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  if (left.byteLength !== right.byteLength) return false;

  for (let index = 0; index < left.byteLength; index++)
    if (left[index] !== right[index]) return false;

  return true;
}

function checkedBytes(value: Uint8Array): Uint8Array {
  if (!value.byteLength || value.byteLength > MAX_SOURCE_BYTES)
    throw new StudyError('invalid_input', 'source size is outside the allowed range');

  return value;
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
  if (project === undefined) return undefined;

  const originals = inArray(sources.origin, [...uploadedSourceOrigins]);

  return project === null ? originals : and(originals, inProject(project));
}

function inProject(project: ProjectId) {
  return or(
    eq(sources.project_id, project),
    sql`EXISTS (
      SELECT 1 FROM ${project_sources}
      WHERE ${project_sources.source_id} = ${sources.id}
        AND ${project_sources.project_id} = ${project}
    )`
  );
}

function selectSources(tx: Transaction) {
  return tx.orm
    .select({ ...getTableColumns(sources), project_name: projects.name })
    .from(sources)
    .leftJoin(projects, eq(projects.id, sources.project_id));
}

type SourceRow = typeof sources.$inferSelect & { project_name: string | null };

function sourceRow(row: SourceRow): Source {
  return {
    id: row.id,
    name: row.name,
    kind: row.kind,
    mime: row.mime,
    origin: row.origin,
    projectId: row.project_id,
    projectName: row.project_name,
    sizeBytes: row.size_bytes,
    sha256: new Uint8Array(row.sha256),
    uri: row.uri,
    createdAt: row.created_at
  };
}

/** Source rows, originals, processing heads and extractions; every method runs inside the caller's transaction. */
function invalidBackupAsset(): never {
  throw new StudyError('invalid_input', 'Backup assets are incomplete');
}

@Injectable()
export class SourcesRepository {
  find(tx: Transaction, id: SourceId): Source | null {
    const row = selectSources(tx).where(eq(sources.id, id)).get();

    return row ? sourceRow(row) : null;
  }

  require(tx: Transaction, id: SourceId): Source {
    const source = this.find(tx, id);

    if (!source) throw new StudyError('not_found', 'source not found');

    return source;
  }

  list(tx: Transaction, input: SourcePageInput): Source[] {
    return selectSources(tx)
      .where(
        and(
          uploadedFor(input.uploadedFor),
          input.nameContains
            ? sql`instr(lower(${sources.name}), lower(${input.nameContains})) > 0`
            : undefined,
          input.before === undefined ? undefined : lt(sources.id, input.before),
          input.projectId === undefined ? undefined : eq(sources.project_id, input.projectId)
        )
      )
      .orderBy(desc(sources.id))
      .limit(input.limit)
      .all()
      .map(sourceRow);
  }

  count(tx: Transaction, input: CountSourcesInput): bigint {
    return (
      tx.orm
        .select({ count: sql<bigint>`count(*)` })
        .from(sources)
        .where(eq(sources.project_id, input.projectId))
        .get()?.count ?? 0n
    );
  }

  belongsToProject(tx: Transaction, id: SourceId, projectId: ProjectId): boolean {
    return (
      tx.orm
        .select({ id: sources.id })
        .from(sources)
        .where(and(eq(sources.id, id), inProject(projectId)))
        .get() !== undefined
    );
  }

  projectExists(tx: Transaction, id: ProjectId): boolean {
    return (
      tx.orm.select({ id: projects.id }).from(projects).where(eq(projects.id, id)).get() !==
      undefined
    );
  }

  processing(tx: Transaction, id: SourceId): SourceProcessing | null {
    const row = tx.orm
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

  requireProcessing(tx: Transaction, id: SourceId): SourceProcessing {
    const state = this.processing(tx, id);

    if (!state) throw new StudyError('not_found', 'source processing not found');

    return state;
  }

  /** The processing head at `expectedRevision`, and at `requestId` when given. */
  checkProcessing(
    tx: Transaction,
    id: SourceId,
    expectedRevision: number,
    requestId?: string
  ): SourceProcessing {
    const current = this.requireProcessing(tx, id);

    if (
      current.revision !== expectedRevision ||
      (requestId !== undefined && current.requestId !== requestId)
    )
      throw new StudyError('invalid_input', 'source processing is stale');

    return current;
  }

  publishedRequest(tx: Transaction, id: SourceId): string | null {
    return (
      tx.orm
        .select({ requestId: source_processing.published_request_id })
        .from(source_processing)
        .where(eq(source_processing.source_id, id))
        .get()?.requestId ?? null
    );
  }

  processingJob(tx: Transaction, id: SourceId): SourceProcessingJob {
    const row = tx.orm
      .select()
      .from(source_processing)
      .where(eq(source_processing.source_id, id))
      .get();

    if (!row) throw new StudyError('not_found', 'Source processing is unavailable');

    const request = tx.orm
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

  eventExists(tx: Transaction, eventId: string): boolean {
    return (
      tx.orm
        .select({ id: workflowEvents.eventId })
        .from(workflowEvents)
        .where(eq(workflowEvents.eventId, eventId))
        .get() !== undefined
    );
  }

  create(tx: Transaction, input: NewSource, createdAt: bigint): Source {
    const bytes = checkedBytes(input.bytes);
    const name = input.name.trim();

    if (!name) throw new StudyError('invalid_input', 'a source needs a name');

    const id = sourceIdSchema.parse(
      BigInt(
        tx.orm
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
          .run().lastInsertRowid
      )
    );

    tx.orm.insert(source_blobs).values({ source_id: id, bytes: bytes }).run();
    tx.orm
      .insert(source_processing)
      .values({ source_id: id, revision: 1n, request_id: input.requestId })
      .run();
    tx.orm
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

  replace(tx: Transaction, input: SourceReplacement): SourceProcessing {
    this.checkProcessing(tx, input.id, input.expectedRevision);
    const bytes = checkedBytes(input.bytes);

    if (
      !Number.isSafeInteger(input.expectedRevision) ||
      input.expectedRevision >= Number.MAX_SAFE_INTEGER
    )
      throw new StudyError('invalid_input', 'source revision cannot be incremented');

    const name = input.name.trim();

    if (!name) throw new StudyError('invalid_input', 'a source needs a name');

    const next = BigInt(input.expectedRevision) + 1n;

    tx.orm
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
    tx.orm
      .update(source_blobs)
      .set({ bytes: bytes })
      .where(eq(source_blobs.source_id, input.id))
      .run();
    const updated = this.require(tx, input.id);

    tx.orm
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
    tx.orm
      .update(source_processing)
      .set({ revision: next, request_id: input.requestId })
      .where(eq(source_processing.source_id, input.id))
      .run();

    return this.requireProcessing(tx, input.id);
  }

  setRequest(tx: Transaction, id: SourceId, requestId: string): void {
    tx.orm
      .update(source_processing)
      .set({ request_id: requestId })
      .where(eq(source_processing.source_id, id))
      .run();
  }

  setProject(tx: Transaction, id: SourceId, projectId: ProjectId | null): void {
    tx.orm.update(sources).set({ project_id: projectId }).where(eq(sources.id, id)).run();
  }

  blockText(tx: Transaction, documentId: ContentSnapshotId, ordinal: number): string | null {
    return (
      tx.orm
        .select({ text: blocks.text })
        .from(blocks)
        .where(and(eq(blocks.document_id, documentId), eq(blocks.ordinal, BigInt(ordinal))))
        .get()?.text ?? null
    );
  }

  /** Stores `document` as the current extraction unless this request already published one. */
  publish(
    tx: Transaction,
    input: SourcePublication,
    createdAt: bigint
  ): { documentId: ContentSnapshotId; published: boolean } {
    const current = this.checkProcessing(tx, input.id, input.expectedRevision, input.requestId);

    // A step may retry after the document committed but before its result was journaled.
    if (current.documentId !== null && this.publishedRequest(tx, input.id) === input.requestId)
      return { documentId: current.documentId, published: false };

    const doc = input.document;

    if (!doc.blocks.some((block) => hasTextualContent(block.content)))
      throw new StudyError('invalid_input', 'Source extraction contains no readable content');

    for (const block of doc.blocks) {
      if (block.content.type !== 'image') continue;

      const asset = tx.orm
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
        throw new StudyError('invalid_input', 'Managed image revision is unavailable');
    }

    const id = contentSnapshotIdSchema.parse(
      BigInt(
        tx.orm
          .insert(content_snapshots)
          .values({
            source_id: input.id,
            extractor: doc.meta.extractor as typeof content_snapshots.$inferInsert.extractor,
            extractor_version: BigInt(doc.meta.extractorVersion),
            meta: JSON.stringify(doc.meta),
            created_at: createdAt
          })
          .run().lastInsertRowid
      )
    );

    doc.blocks.forEach((block, ordinal) =>
      tx.orm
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
        .run()
    );

    let ordinal = 0n;

    doc.blocks.forEach((block, index) => {
      if (!block.text.trim()) return;

      tx.orm
        .insert(chunks)
        .values({
          document_id: id,
          ordinal: ordinal++,
          first_block: BigInt(index),
          last_block: BigInt(index),
          anchor: JSON.stringify(block.anchor),
          text: block.text,
          content_hash: sha256(block.text)
        })
        .run();
    });
    tx.orm
      .update(source_processing)
      .set({ document_id: id, published_request_id: input.requestId })
      .where(eq(source_processing.source_id, input.id))
      .run();

    return { documentId: id, published: true };
  }

  private readDocument(tx: Transaction, row: { id: ContentSnapshotId; meta: string }) {
    const rows = tx.orm
      .select()
      .from(blocks)
      .where(eq(blocks.document_id, row.id))
      .orderBy(asc(blocks.ordinal))
      .all()
      .map(storedBlock);

    return {
      id: row.id,
      document: documentSchema.parse({ meta: JSON.parse(row.meta), blocks: rows })
    };
  }

  currentDocument(
    tx: Transaction,
    id: SourceId
  ): { id: ContentSnapshotId; document: Document } | null {
    const row = tx.orm
      .select({ id: content_snapshots.id, meta: content_snapshots.meta })
      .from(source_processing)
      .innerJoin(content_snapshots, eq(content_snapshots.id, source_processing.document_id))
      .where(eq(source_processing.source_id, id))
      .get();

    return row ? this.readDocument(tx, row) : null;
  }

  historicalDocument(
    tx: Transaction,
    input: { id: ContentSnapshotId; sourceId: SourceId; projectId: ProjectId | null }
  ): { id: ContentSnapshotId; document: Document } | null {
    const row = tx.orm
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

    return row ? this.readDocument(tx, row) : null;
  }

  snapshot(tx: Transaction, id: SourceId, revision: number) {
    const row = tx.orm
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

  original(tx: Transaction, id: SourceId): Uint8Array<ArrayBuffer> | null {
    const blob = tx.orm.select().from(source_blobs).where(eq(source_blobs.source_id, id)).get();

    return blob ? new Uint8Array(blob.bytes) : null;
  }

  recordingReceipt(tx: Transaction, requestId: string): RecordingReceipt | null {
    const row = tx.orm
      .select()
      .from(source_recording_imports)
      .where(eq(source_recording_imports.request_id, requestId))
      .get();

    return row ? { sourceId: row.source_id, hash: row.input_hash } : null;
  }

  saveRecordingReceipt(tx: Transaction, input: RecordingReceiptInput): void {
    tx.orm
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

  noteExists(tx: Transaction, id: NoteId): boolean {
    return tx.orm.select({ id: notes.id }).from(notes).where(eq(notes.id, id)).get() !== undefined;
  }

  /** Every correlation whose events or runs carry this source's content. */
  retirementCorrelations(tx: Transaction, id: SourceId): string[] {
    return tx.orm
      .all<{ id: string }>(
        sql`
          SELECT request_id AS id FROM source_processing WHERE source_id=${id}
          UNION SELECT published_request_id FROM source_processing WHERE source_id=${id} AND published_request_id IS NOT NULL
          UNION SELECT correlation_id FROM workflow_events
            WHERE type IN ('SourceProcessingRequested','SourceCorrectionRequested','SourceProcessingFailed','SourceIndexed','SourceProjectChanged')
            AND CAST(json_extract(payload,'$.sourceId') AS TEXT)=${String(id)}
          UNION SELECT json_extract(input,'$.event.correlationId') FROM workflow_instances
            WHERE json_extract(input,'$.event.type') IN ('SourceProcessingRequested','SourceCorrectionRequested')
            AND CAST(json_extract(input,'$.event.sourceId') AS TEXT)=${String(id)}
        `
      )
      .map((row) => row.id)
      .filter((value): value is string => typeof value === 'string' && value.length > 0);
  }

  deletionBlockers(tx: Transaction, id: SourceId): DeletionBlocker[] {
    const blockedBy: DeletionBlocker[] = [];

    if (
      tx.orm.get(sql`SELECT 1 FROM (
        SELECT body.source_id FROM citations c JOIN content_snapshots body ON body.id=c.document_id WHERE body.source_id IS NOT NULL
        UNION ALL SELECT source_id FROM note_context_sources
        UNION ALL SELECT source_id FROM note_reply_sources
        UNION ALL SELECT source_id FROM page_inputs WHERE source_id IS NOT NULL
        UNION ALL SELECT source_id FROM material_evidence_inputs WHERE source_id IS NOT NULL
        UNION ALL SELECT source_id FROM learning_practice_inputs WHERE source_id IS NOT NULL
      ) WHERE source_id=${id} LIMIT 1`)
    )
      blockedBy.push('exact_inputs');

    if (
      tx.orm
        .get(sql`SELECT 1 FROM ${document_assets} a JOIN content_snapshots body ON body.id=a.document_id
        WHERE a.source_id=${id} AND body.source_id IS NOT ${id} LIMIT 1`)
    )
      blockedBy.push('image_assets');

    return blockedBy;
  }

  deletionPreview(tx: Transaction, id: SourceId): SourceDeletionPreview {
    const source = this.require(tx, id);
    const revisions = tx.orm.get<{ n: bigint }>(
      sql`SELECT count(*) n FROM source_snapshots WHERE source_id=${id}`
    );
    const extractions = tx.orm.get<{ n: bigint }>(
      sql`SELECT count(*) n FROM source_extraction_revisions WHERE source_id=${id}`
    );

    return {
      sourceId: id,
      name: source.name,
      revisionCount: revisions?.n ?? 0n,
      extractionCount: extractions?.n ?? 0n,
      blockedBy: this.deletionBlockers(tx, id),
      retainedCopies: 'authored_outputs_and_raw_note_records'
    };
  }

  delete(tx: Transaction, id: SourceId): boolean {
    if (this.deletionBlockers(tx, id).length)
      throw new StudyError('invalid_input', 'Exact evidence or image assets retain this source');

    tx.orm
      .delete(source_extraction_revisions)
      .where(eq(source_extraction_revisions.source_id, id))
      .run();
    tx.orm.delete(content_snapshots).where(eq(content_snapshots.source_id, id)).run();
    tx.orm.delete(note_sources).where(eq(note_sources.source_id, id)).run();

    return tx.orm.delete(sources).where(eq(sources.id, id)).run().changes !== 0;
  }

  extraction(tx: Transaction, input: ExactExtractionInput): ExactExtraction {
    const row = tx.orm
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

    if (!row) throw new StudyError('not_found', 'Exact source extraction is unavailable');

    const document = this.readDocument(tx, { id: input.snapshotId, meta: row.meta }).document;

    return {
      sourceId: input.sourceId,
      revision: input.revision,
      snapshotId: input.snapshotId,
      name: row.name,
      document
    };
  }

  /** The published extraction of the current revision, or null while processing is pending. */
  currentExtraction(tx: Transaction, id: SourceId): ExactExtraction | null {
    const state = tx.orm
      .select()
      .from(source_processing)
      .where(eq(source_processing.source_id, id))
      .get();

    if (!state) throw new StudyError('not_found', 'Source is unavailable');

    if (state.request_id !== state.published_request_id || state.document_id === null) return null;

    return this.extraction(tx, {
      sourceId: id,
      revision: state.revision,
      snapshotId: state.document_id
    });
  }

  private extractionRows(tx: Transaction) {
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

  extractions(
    tx: Transaction,
    { sourceId, limit, before }: ExtractionHistoryInput
  ): ExtractionPage {
    const rows: ExtractionIdentity[] = this.extractionRows(tx)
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

  revisionExport(tx: Transaction, input: RevisionExportInput): RevisionExport {
    const row = tx.orm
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

    if (!row) throw new StudyError('not_found', 'Exact original source revision is unavailable');

    return { ...input, name: row.name, mime: row.mime, bytes: new Uint8Array(row.bytes) };
  }

  private assertNote(tx: Transaction, noteId: NoteId): void {
    if (
      !this.noteExists(tx, noteId) ||
      tx.orm.select().from(note_deletions).where(eq(note_deletions.note_id, noteId)).get()
    )
      throw new StudyError('not_found', 'Note is unavailable');
  }

  noteSources(tx: Transaction, input: NoteSourcesInput): NoteSource[] {
    this.assertNote(tx, input.noteId);

    return tx.orm
      .select({
        id: sources.id,
        name: sources.name,
        kind: sources.kind,
        revision: source_processing.revision,
        snapshotId: source_processing.document_id,
        position: note_sources.position,
        requestId: source_processing.request_id,
        publishedRequestId: source_processing.published_request_id
      })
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
      .map(({ publishedRequestId, requestId, ...row }) => ({
        ...row,
        snapshotId: publishedRequestId === requestId ? row.snapshotId : null,
        pending: requestId !== publishedRequestId
      }));
  }

  /** Whether the note has the source attached and not archived. */
  noteHasSource(tx: Transaction, { noteId, sourceId }: SourceLink): boolean {
    this.assertNote(tx, noteId);

    return (
      tx.orm
        .select({ id: note_sources.source_id })
        .from(note_sources)
        .where(
          and(
            eq(note_sources.note_id, noteId),
            eq(note_sources.source_id, sourceId),
            isNull(note_sources.archived_at)
          )
        )
        .get() !== undefined
    );
  }

  archiveNoteSource(tx: Transaction, input: SourceLink & { archivedAt: bigint | null }): void {
    const changed = tx.orm
      .update(note_sources)
      .set({ archived_at: input.archivedAt })
      .where(
        and(eq(note_sources.source_id, input.sourceId), eq(note_sources.note_id, input.noteId))
      )
      .returning({ id: note_sources.source_id })
      .get();

    if (!changed) throw new StudyError('not_found', 'Note item is unavailable');
  }

  attach(tx: Transaction, input: SourceLink): void {
    this.assertNote(tx, input.noteId);
    const last = tx.orm
      .select({ position: note_sources.position })
      .from(note_sources)
      .where(eq(note_sources.note_id, input.noteId))
      .orderBy(desc(note_sources.position))
      .get();

    tx.orm
      .insert(note_sources)
      .values({
        note_id: input.noteId,
        source_id: input.sourceId,
        position: (last?.position ?? -1n) + 1n
      })
      .onConflictDoNothing()
      .run();
    tx.orm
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

  citationEvidence(
    tx: Transaction,
    input: {
      sourceId: SourceId;
      documentId: ContentSnapshotId;
      blockOrdinal: number;
      quote: string;
    }
  ): { sourceName: string; blockId: string; anchor: Anchor } | null {
    const row = tx.orm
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

  private pinned(tx: Transaction, snapshotId: ContentSnapshotId): boolean {
    return !!tx.orm.get(sql`SELECT 1 FROM (
      SELECT snapshot_id FROM note_context_sources
      UNION ALL SELECT snapshot_id FROM note_reply_sources
      UNION ALL SELECT source_snapshot_id FROM page_inputs
      UNION ALL SELECT source_snapshot_id FROM material_evidence_inputs
      UNION ALL SELECT source_snapshot_id FROM learning_practice_inputs
      UNION ALL SELECT document_id FROM source_processing
      UNION ALL SELECT document_id FROM citations
    ) WHERE snapshot_id=${snapshotId} LIMIT 1`);
  }

  historyPreview(tx: Transaction, input: SourceHistoryInput): SourceHistoryPreview {
    const source = tx.orm.select().from(sources).where(eq(sources.id, input.sourceId)).get();

    if (!source) throw new StudyError('not_found', 'Source not found');

    const current = tx.orm
      .select()
      .from(source_processing)
      .where(eq(source_processing.source_id, input.sourceId))
      .get();
    const candidates = this.extractionRows(tx)
      .where(
        and(
          eq(source_extraction_revisions.source_id, input.sourceId),
          input.snapshotId === undefined
            ? undefined
            : eq(source_extraction_revisions.snapshot_id, input.snapshotId),
          sql`${source_extraction_revisions.snapshot_id} NOT IN (SELECT snapshot_id FROM source_extraction_revisions WHERE source_id=${input.sourceId} ORDER BY snapshot_id DESC LIMIT ${input.keepLatest})`
        )
      )
      .orderBy(asc(source_extraction_revisions.snapshot_id))
      .limit(100)
      .all();
    const value = {
      sourceId: input.sourceId,
      keepLatest: input.keepLatest,
      ...(input.snapshotId === undefined ? {} : { snapshotId: input.snapshotId }),
      name: source.name,
      candidates,
      blockedSnapshotIds: candidates
        .filter((item) => this.pinned(tx, item.snapshotId))
        .map((item) => item.snapshotId),
      semantics: 'retire_extractions_keep_original_revisions' as const
    };

    return { ...value, token: impactToken({ value, current }) };
  }

  retireExtractions(tx: Transaction, sourceId: SourceId, ids: readonly ContentSnapshotId[]): void {
    if (!ids.length) return;

    tx.orm
      .delete(source_extraction_revisions)
      .where(
        and(
          eq(source_extraction_revisions.source_id, sourceId),
          inArray(source_extraction_revisions.snapshot_id, [...ids])
        )
      )
      .run();
    tx.orm
      .delete(content_snapshots)
      .where(inArray(content_snapshots.id, [...ids]))
      .run();
  }

  /** Completed captures that own a retired output, or the before text of a correction. */
  extractionCorrelations(
    tx: Transaction,
    sourceId: SourceId,
    snapshotIds: readonly ContentSnapshotId[]
  ): ExtractionCorrelations {
    if (!snapshotIds.length) return { ids: [], inputIds: [] };

    const documents = sql.join(
      snapshotIds.map((id) => sql`${id}`),
      sql`, `
    );
    const correlations = (type: string) =>
      tx.orm
        .all<{ id: string }>(
          sql`SELECT correlation_id AS id FROM workflow_events
            WHERE type=${type}
            AND CAST(json_extract(payload,'$.sourceId') AS TEXT)=${String(sourceId)}
            AND CAST(json_extract(payload,'$.documentId') AS INTEGER) IN (${documents})`
        )
        .map((row) => row.id);

    return {
      ids: correlations('SourceIndexed'),
      inputIds: correlations('SourceCorrectionRequested')
    };
  }

  /** Whether stored originals, managed images and current revisions are complete. */
  validateBackup(tx: Transaction): boolean {
    this.validateOriginals(tx);
    this.validateImageAssets(tx);
    this.validateSourceRevisions(tx);

    return true;
  }

  private validateOriginals(tx: Transaction): void {
    for (const source of tx.orm.select().from(sources).all()) {
      const bytes = this.original(tx, source.id) ?? invalidBackupAsset();

      if (
        BigInt(bytes.byteLength) !== source.size_bytes ||
        !sameBytes(sha256(bytes), source.sha256)
      )
        invalidBackupAsset();
    }
  }

  private validateImageAssets(tx: Transaction): void {
    for (const block of tx.orm.select().from(blocks).all()) {
      const content = decodeBlockContent(block.content);

      if (content.type !== 'image') continue;

      const root = tx.orm
        .select()
        .from(document_assets)
        .where(eq(document_assets.document_id, block.document_id))
        .all()
        .find((row) => row.block_id === block.editing_id);

      if (
        !root ||
        root.source_id !== content.sourceId ||
        root.revision !== BigInt(content.revision)
      )
        invalidBackupAsset();

      const asset = this.snapshot(tx, root!.source_id, Number(root!.revision));

      if (!asset || asset.kind !== 'image' || !asset.mime.toLowerCase().startsWith('image/'))
        invalidBackupAsset();
    }
  }

  private validateSourceRevisions(tx: Transaction): void {
    for (const blob of tx.orm.select().from(source_snapshots).all()) {
      if (!blob.bytes.length) invalidBackupAsset();

      const current = tx.orm
        .select({ revision: source_processing.revision })
        .from(source_processing)
        .where(eq(source_processing.source_id, blob.source_id))
        .get();

      if (current?.revision !== blob.revision) continue;

      const bytes = this.original(tx, blob.source_id);

      if (bytes && !sameBytes(bytes, blob.bytes)) invalidBackupAsset();
    }
  }
}
