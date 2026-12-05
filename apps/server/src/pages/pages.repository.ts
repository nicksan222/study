import { Injectable } from '@nestjs/common';
import * as c from '@study/contracts';
import * as e from '@study/contracts';
import * as r from '@study/contracts';
import {
  blockIdSchema,
  blockSchema,
  decodeBlockContent,
  documentSchema,
  encodeBlockContent,
  StudyError
} from '@study/contracts';
import type {
  Block,
  ContentSnapshotId,
  ExactPageInput,
  NoteId,
  Page,
  PageCitation,
  PageId,
  PageVersion,
  PageVersionId,
  ProjectId,
  TransformSnapshot
} from '@study/contracts';
import * as s from '@study/db';
import { and, asc, desc, eq, inArray, isNull, lt, or, sql } from '@study/db';
import { page_transform_requests as requests } from '@study/db';
import { CryptoHasher } from 'bun';
import type { z } from 'zod';

import { Clock } from '../core/clock/clock.service.ts';
import type { Transaction } from '../core/database/database.service.ts';
import { impactToken } from '../core/database/impact-token.ts';
import { parseStored as decodeStored } from '../core/workflows/schema-json.service.ts';
import { intentHash } from './decoders/intent.decoder.ts';
import { validRange } from './decoders/range.decoder.ts';
import {
  decodeTransformReport,
  decodeTransformRequest,
  encodeTransformReport,
  encodeTransformRequest
} from './decoders/transform-request.decoder.ts';

type StoreContext = { orm: Transaction['orm']; now: () => bigint };

function required<T>(value: T | undefined | null): T {
  if (value == null) throw new StudyError('not_found', 'Page resource not found');

  return value;
}

function invalid(message: string): never {
  throw new StudyError('invalid_input', message);
}

function storedBlock(row: typeof s.blocks.$inferSelect): Block {
  return blockSchema.parse({
    id: row.editing_id,
    kind: row.kind,
    content: decodeBlockContent(row.content),
    text: row.text,
    anchor: JSON.parse(row.anchor)
  });
}

function sameInput(left: ExactPageInput, right: ExactPageInput) {
  return Bun.deepEquals(left, right);
}

// Reads

function pageReads(ctx: StoreContext) {
  const orm = ctx.orm;

  function aggregate(id: PageId) {
    if (orm.select().from(s.page_deletions).where(eq(s.page_deletions.page_id, id)).get())
      throw new StudyError('not_found', 'Page is deleted');

    return required(orm.select().from(s.pages).where(eq(s.pages.id, id)).get());
  }

  function liveVersion(id: PageVersionId) {
    if (orm.select().from(s.page_retirements).where(eq(s.page_retirements.version_id, id)).get())
      throw new StudyError('not_found', 'Page version body is retired');

    const v = required(orm.select().from(s.page_versions).where(eq(s.page_versions.id, id)).get());

    aggregate(v.page_id);

    return v;
  }

  function content(id: ContentSnapshotId) {
    const snapshot = required(
      orm.select().from(s.content_snapshots).where(eq(s.content_snapshots.id, id)).get()
    );
    const blocks = orm
      .select()
      .from(s.blocks)
      .where(eq(s.blocks.document_id, id))
      .orderBy(asc(s.blocks.ordinal))
      .all()
      .map(storedBlock);

    return documentSchema.parse({ blocks, meta: JSON.parse(snapshot.meta) });
  }

  function inputValue(i: typeof s.page_inputs.$inferSelect): ExactPageInput {
    if (i.page_version_id !== null) return { kind: 'page', versionId: i.page_version_id };

    if (i.source_id !== null)
      return {
        kind: 'source',
        sourceId: i.source_id,
        revision: required(i.source_revision),
        snapshotId: i.source_snapshot_id
      };

    if (i.exact_message_version_id !== null)
      return { kind: 'message', versionId: i.exact_message_version_id };

    throw new StudyError('invalid_input', 'Exact authored input identity is missing');
  }

  function version(id: PageVersionId): PageVersion {
    const v = liveVersion(id);
    const inputs = orm
      .select()
      .from(s.page_inputs)
      .where(eq(s.page_inputs.version_id, id))
      .orderBy(asc(s.page_inputs.position))
      .all();
    const citations = orm
      .select()
      .from(s.page_citations)
      .where(eq(s.page_citations.version_id, id))
      .orderBy(asc(s.page_citations.marker))
      .all()
      .map((x) => ({
        marker: Number(x.marker),
        input: inputValue(required(inputs.find((i) => i.id === x.input_id))),
        anchor: JSON.parse(x.anchor),
        target: x.target === null ? null : JSON.parse(x.target),
        quote: x.quote
      }));

    return {
      id: v.id,
      pageId: v.page_id,
      number: v.number,
      status: v.status,
      operation: v.operation,
      creator: v.creator,
      snapshotId: v.content_snapshot_id,
      instruction: v.instruction,
      language: v.language,
      createdAt: v.created_at,
      publishedAt: v.published_at,
      parents: orm
        .select()
        .from(s.page_version_parents)
        .where(eq(s.page_version_parents.version_id, id))
        .all()
        .map((p) => p.parent_version_id),
      inputs: inputs.map(inputValue),
      unavailableInputs: inputs
        .filter(
          (input) => input.exact_message_version_id !== null && input.message_version_id === null
        )
        .map(inputValue),
      citations,
      document: content(v.content_snapshot_id)
    };
  }

  function head(id: PageId) {
    return orm
      .select()
      .from(s.page_versions)
      .where(
        and(
          eq(s.page_versions.page_id, id),
          eq(s.page_versions.status, 'published'),
          sql`NOT EXISTS(SELECT 1 FROM page_retirements r WHERE r.version_id=${s.page_versions.id})`
        )
      )
      .orderBy(desc(s.page_versions.number))
      .get();
  }

  function sections(snapshotId: ContentSnapshotId | undefined) {
    if (snapshotId === undefined) return 0;

    const row = orm
      .select({ n: sql<number>`count(*)` })
      .from(s.blocks)
      .where(and(eq(s.blocks.document_id, snapshotId), eq(s.blocks.kind, 'heading')))
      .get();

    return Number(row?.n ?? 0);
  }

  function summary(id: PageId) {
    const a = aggregate(id);
    const published = head(id);

    return {
      id: a.id,
      projectIds: orm
        .select()
        .from(s.project_pages)
        .where(eq(s.project_pages.page_id, a.id))
        .orderBy(asc(s.project_pages.project_id))
        .all()
        .map((x) => x.project_id),
      title: a.title,
      description: a.description,
      createdAt: a.created_at,
      updatedAt: a.updated_at,
      archivedAt: a.archived_at,
      headVersionId: published?.id ?? null,
      sections: sections(published?.content_snapshot_id)
    };
  }

  function page(id: PageId) {
    const a = summary(id);

    return { ...a, version: a.headVersionId === null ? null : version(a.headVersionId) };
  }

  const pageFilters = (v: z.infer<typeof r.pageCountInputSchema>) =>
    and(
      v.archived ? sql`${s.pages.archived_at} IS NOT NULL` : isNull(s.pages.archived_at),
      sql`NOT EXISTS(SELECT 1 FROM page_deletions d WHERE d.page_id=${s.pages.id})`,
      v.projectId === undefined
        ? undefined
        : sql`EXISTS(SELECT 1 FROM project_pages p WHERE p.page_id=${s.pages.id} AND p.project_id=${v.projectId})`,
      v.noteId === undefined
        ? undefined
        : sql`EXISTS(SELECT 1 FROM note_pages p WHERE p.page_id=${s.pages.id} AND p.note_id=${v.noteId} AND p.archived_at IS NULL)`
    );

  function count(v: z.infer<typeof r.pageCountInputSchema>) {
    return required(
      orm
        .select({ count: sql<bigint>`count(*)` })
        .from(s.pages)
        .where(
          and(
            pageFilters(v),
            sql`EXISTS(SELECT 1 FROM page_versions v WHERE v.page_id=${s.pages.id} AND v.status='published' AND NOT EXISTS(SELECT 1 FROM page_retirements r WHERE r.version_id=v.id))`
          )
        )
        .get()
    ).count;
  }

  function pages(v: z.infer<typeof r.listSchema>) {
    const rows = orm
      .select()
      .from(s.pages)
      .where(and(pageFilters(v), v.cursor === undefined ? undefined : lt(s.pages.id, v.cursor)))
      .orderBy(desc(s.pages.id))
      .limit(v.limit + 1)
      .all();

    return {
      items: rows.slice(0, v.limit).map((x) => summary(x.id)),
      nextCursor: rows.length > v.limit ? required(rows[v.limit - 1]).id : null
    };
  }

  function versions(v: z.infer<typeof r.versionsSchema>) {
    aggregate(v.pageId);
    const rows = orm
      .select()
      .from(s.page_versions)
      .where(
        and(
          eq(s.page_versions.page_id, v.pageId),
          v.cursor === undefined
            ? undefined
            : sql`${s.page_versions.number} < (SELECT number FROM page_versions WHERE id=${v.cursor} AND page_id=${v.pageId})`,
          sql`NOT EXISTS(SELECT 1 FROM page_retirements r WHERE r.version_id=${s.page_versions.id})`
        )
      )
      .orderBy(desc(s.page_versions.number))
      .limit(v.limit + 1)
      .all();

    return {
      items: rows.slice(0, v.limit).map((x) => version(x.id)),
      nextCursor: rows.length > v.limit ? required(rows[v.limit - 1]).id : null
    };
  }

  function generationRequest(id: string) {
    return orm
      .select()
      .from(s.page_generation_requests)
      .where(eq(s.page_generation_requests.id, id))
      .get();
  }

  return {
    generationRequest,
    aggregate,
    liveVersion,
    content,
    inputValue,
    version,
    head,
    summary,
    page,
    pages,
    count,
    versions
  };
}

// Evidence

function pageEvidence(ctx: StoreContext) {
  const reads = pageReads(ctx);

  const orm = ctx.orm;
  const { version, content } = reads;

  function assertMessage(i: Extract<ExactPageInput, { kind: 'message' }>, inherited: boolean) {
    const row = orm
      .select()
      .from(s.message_versions)
      .where(eq(s.message_versions.id, i.versionId))
      .get();

    if (!row && inherited) return;

    if (required(row).status !== 'complete') invalid('Message input must be complete');
  }

  function assertSource(i: Extract<ExactPageInput, { kind: 'source' }>) {
    required(
      orm
        .select()
        .from(s.source_snapshots)
        .where(
          and(
            eq(s.source_snapshots.source_id, i.sourceId),
            eq(s.source_snapshots.revision, i.revision)
          )
        )
        .get()
    );

    if (i.snapshotId !== null) {
      const snap = required(
        orm.select().from(s.content_snapshots).where(eq(s.content_snapshots.id, i.snapshotId)).get()
      );

      if (snap.source_id !== i.sourceId) invalid('Input extraction belongs to another source');

      required(
        orm
          .select()
          .from(s.source_extraction_revisions)
          .where(
            and(
              eq(s.source_extraction_revisions.source_id, i.sourceId),
              eq(s.source_extraction_revisions.revision, i.revision),
              eq(s.source_extraction_revisions.snapshot_id, i.snapshotId)
            )
          )
          .get()
      );
    }
  }

  function assertInput(i: ExactPageInput, inherited = false) {
    switch (i.kind) {
      case 'page':
        if (version(i.versionId).status !== 'published') invalid('Page input must be published');

        return;
      case 'message':
        return assertMessage(i, inherited);
      case 'source':
        return assertSource(i);
    }
  }

  function assertCitations(citations: readonly PageCitation[]) {
    for (const citation of citations) {
      if (citation.target === null) continue;

      const input = citation.input;
      const body =
        input.kind === 'page'
          ? version(input.versionId).document
          : input.kind === 'source' && input.snapshotId !== null
            ? content(input.snapshotId)
            : null;

      const block = body?.blocks.find((block) => block.id === citation.target?.blockId);

      if (
        !body ||
        !block ||
        !Bun.deepEquals(block.anchor, citation.anchor) ||
        !validRange(body, citation.target, citation.quote)
      )
        invalid('Citation target must match its exact input and quote');
    }
  }

  function insertEvidence(
    id: PageVersionId,
    inputs: readonly ExactPageInput[],
    citations: readonly PageCitation[],
    allowUnavailableMessages = false
  ) {
    const equivalence = sameInput;

    if (inputs.some((x, i) => inputs.slice(0, i).some((y) => equivalence(x, y))))
      invalid('Duplicate exact inputs');

    const rows = inputs.map((i, position) => {
      assertInput(i, allowUnavailableMessages);

      return orm
        .insert(s.page_inputs)
        .values({
          version_id: id,
          position: BigInt(position),
          page_version_id: i.kind === 'page' ? i.versionId : null,
          source_id: i.kind === 'source' ? i.sourceId : null,
          source_revision: i.kind === 'source' ? i.revision : null,
          source_snapshot_id: i.kind === 'source' ? i.snapshotId : null,
          message_version_id:
            i.kind === 'message' &&
            orm
              .select()
              .from(s.message_versions)
              .where(eq(s.message_versions.id, i.versionId))
              .get()
              ? i.versionId
              : null,
          exact_message_version_id: i.kind === 'message' ? i.versionId : null
        })
        .returning()
        .get();
    });

    for (const x of citations) {
      const at = inputs.findIndex((i) => equivalence(i, x.input));

      if (at < 0) invalid('Citation must reference a declared exact input');

      if (x.target !== null) {
        if (x.target.start < 0 || x.target.end < x.target.start) invalid('Invalid citation target');
      }

      orm
        .insert(s.page_citations)
        .values({
          version_id: id,
          marker: BigInt(x.marker),
          input_id: required(rows[at]).id,
          anchor: JSON.stringify(x.anchor),
          target: x.target === null ? null : JSON.stringify(x.target),
          quote: x.quote
        })
        .run();
    }
  }

  function assertBlockOwnership(body: z.infer<typeof documentSchema>, owner?: PageId) {
    const ids = body.blocks.map((b) => b.id);

    if (!ids.length) return;

    const existing = orm
      .select({ pageId: s.page_versions.page_id })
      .from(s.blocks)
      .innerJoin(s.page_versions, eq(s.blocks.document_id, s.page_versions.content_snapshot_id))
      .where(inArray(s.blocks.editing_id, ids))
      .all();

    if (existing.some((x) => owner === undefined || x.pageId !== owner))
      invalid('Editing identities belong to another page');

    if (
      owner === undefined &&
      orm.select().from(s.blocks).where(inArray(s.blocks.editing_id, ids)).get()
    )
      invalid('New authored blocks require fresh identities');
  }

  return { assertInput, assertCitations, insertEvidence, assertBlockOwnership };
}

// Revisions

function pageRevisions(ctx: StoreContext) {
  const reads = pageReads(ctx);
  const evidence = pageEvidence(ctx);

  const orm = ctx.orm;
  const now = ctx.now;
  const { aggregate, liveVersion } = reads;
  const { insertEvidence } = evidence;

  function insertVersion(
    pageId: PageId,
    body: z.infer<typeof documentSchema>,
    parents: readonly PageVersionId[],
    inputs: readonly ExactPageInput[],
    citations: readonly z.infer<typeof c.pageCitationSchema>[],
    operation: PageVersion['operation'] = 'original',
    creator: PageVersion['creator'] = 'user',
    instruction: string | null = null,
    language: string | null = null
  ) {
    aggregate(pageId);
    c.authoredContentSchema.parse(body);

    for (const block of body.blocks) {
      if (block.content.type !== 'image') continue;

      const image = orm
        .select()
        .from(s.source_snapshots)
        .where(
          and(
            eq(s.source_snapshots.source_id, block.content.sourceId),
            eq(s.source_snapshots.revision, BigInt(block.content.revision))
          )
        )
        .get();

      if (!image || image.kind !== 'image' || !image.mime.toLowerCase().startsWith('image/'))
        invalid('Managed image revision is unavailable');
    }

    const time = now();
    const snapshot = orm
      .insert(s.content_snapshots)
      .values({
        extractor_version: BigInt(body.meta.extractorVersion),
        meta: JSON.stringify(body.meta),
        created_at: time
      })
      .returning()
      .get();

    body.blocks.forEach((b, i) => {
      orm
        .insert(s.blocks)
        .values({
          document_id: snapshot.id,
          ordinal: BigInt(i),
          kind: b.kind,
          editing_id: b.id,
          content: encodeBlockContent(b.content),
          text: b.text,
          anchor: JSON.stringify(b.anchor)
        })
        .run();
    });
    const last = orm
      .select()
      .from(s.page_versions)
      .where(eq(s.page_versions.page_id, pageId))
      .orderBy(desc(s.page_versions.number))
      .get();
    const row = orm
      .insert(s.page_versions)
      .values({
        page_id: pageId,
        number: (last?.number ?? 0n) + 1n,
        content_snapshot_id: snapshot.id,
        operation,
        creator,
        instruction,
        language,
        created_at: time
      })
      .returning()
      .get();

    for (const id of new Set(parents))
      orm
        .insert(s.page_version_parents)
        .values({ version_id: row.id, parent_version_id: id, page_id: pageId })
        .run();

    insertEvidence(row.id, inputs, citations, true);

    return row;
  }

  function publish(id: PageVersionId) {
    const v = liveVersion(id);

    orm
      .update(s.page_versions)
      .set({ status: 'published', published_at: now() })
      .where(eq(s.page_versions.id, id))
      .run();
    orm.update(s.pages).set({ updated_at: now() }).where(eq(s.pages.id, v.page_id)).run();
  }

  return { insertVersion, publish };
}

// Editing

type GeneratedMetadata = Pick<
  z.infer<typeof e.createGeneratedSchema>,
  'operation' | 'instruction' | 'language'
>;

function creationMetadata(
  generated?: GeneratedMetadata
): Pick<PageVersion, 'operation' | 'creator' | 'instruction' | 'language'> {
  if (generated) return { ...generated, creator: 'agent' };

  return { operation: 'original', creator: 'user', instruction: null, language: null };
}

/** Derive stable block identities from a key so idempotent copies stay deterministic. */
function rekeyBlocks(document: z.infer<typeof documentSchema>, key: string) {
  return {
    ...document,
    blocks: document.blocks.map((b) => ({
      ...b,
      id: blockIdSchema.parse(new CryptoHasher('sha256').update(key + ':' + b.id).digest('hex'))
    }))
  };
}

function pageEditing(ctx: StoreContext) {
  const reads = pageReads(ctx);
  const revisions = pageRevisions(ctx);
  const evidence = pageEvidence(ctx);

  const orm = ctx.orm;
  const now = ctx.now;
  const { aggregate, version, head, page, content } = reads;
  const { insertVersion, publish } = revisions;
  const { assertInput, assertCitations, assertBlockOwnership } = evidence;

  function attach(v: z.infer<typeof r.linkSchema>) {
    aggregate(v.pageId);
    const last = orm
      .select()
      .from(s.note_pages)
      .where(eq(s.note_pages.note_id, v.noteId))
      .orderBy(desc(s.note_pages.position))
      .get();

    orm
      .insert(s.note_pages)
      .values({
        note_id: v.noteId,
        page_id: v.pageId,
        position: (last?.position ?? -1n) + 1n
      })
      .onConflictDoNothing()
      .run();

    for (const project of orm
      .select()
      .from(s.project_notes)
      .where(eq(s.project_notes.note_id, v.noteId))
      .all())
      orm
        .insert(s.project_pages)
        .values({ project_id: project.project_id, page_id: v.pageId })
        .onConflictDoNothing()
        .run();
  }

  function create(v: z.infer<typeof e.createSchema>, generated?: GeneratedMetadata): Page {
    const hash = JSON.stringify(intentHash(e.createSchema, v));
    const replay = orm.select().from(s.pages).where(eq(s.pages.create_key, v.createKey)).get();

    if (replay) {
      if (generated) invalid('Generated creation key already belongs to an existing page');

      if (replay.creation_intent !== hash) invalid('Creation key already has another intent');

      return page(replay.id);
    }

    v.inputs.forEach((i) => assertInput(i));
    assertCitations(v.citations);
    assertBlockOwnership(v.document);
    const time = now();
    const a = orm
      .insert(s.pages)
      .values({
        title: v.title,
        create_key: v.createKey,
        creation_intent: hash,
        created_at: time,
        updated_at: time
      })
      .returning()
      .get();
    const metadata = creationMetadata(generated);
    const row = insertVersion(
      a.id,
      v.document,
      [],
      v.inputs,
      v.citations,
      metadata.operation,
      metadata.creator,
      metadata.instruction,
      metadata.language
    );

    publish(row.id);

    if (v.projectId !== undefined)
      orm.insert(s.project_pages).values({ project_id: v.projectId, page_id: a.id }).run();

    if (v.noteId !== undefined) attach({ pageId: a.id, noteId: v.noteId });

    return page(a.id);
  }

  function createResult(v: z.infer<typeof e.createSchema>) {
    const replayed =
      orm
        .select({ id: s.pages.id })
        .from(s.pages)
        .where(eq(s.pages.create_key, v.createKey))
        .get() !== undefined;

    return { page: create(v), replayed };
  }

  function replayEdit(pageId: PageId, key: string, operation: 'save' | 'restore', intent: string) {
    aggregate(pageId);
    const receipt = orm
      .select()
      .from(s.page_edit_receipts)
      .where(and(eq(s.page_edit_receipts.page_id, pageId), eq(s.page_edit_receipts.key, key)))
      .get();

    if (!receipt) return;

    if (receipt.operation !== operation || receipt.intent !== intent)
      invalid('Edit key already has another intent');

    return {
      outcome: receipt.outcome,
      replayed: true,
      expectedVersionId: receipt.expected_version_id,
      currentVersionId: receipt.current_version_id,
      submittedVersionId: receipt.submitted_version_id
    };
  }

  function edit(
    v: z.infer<typeof e.saveSchema>,
    operation: 'save' | 'restore',
    intent: string,
    sourceId = v.expectedVersionId
  ) {
    const replay = replayEdit(v.pageId, v.key, operation, intent);

    if (replay) return replay;

    const expected = version(v.expectedVersionId),
      source = version(sourceId),
      current = required(head(v.pageId));

    if (
      expected.pageId !== v.pageId ||
      source.pageId !== v.pageId ||
      expected.status !== 'published' ||
      source.status !== 'published'
    )
      invalid('Edit requires published history of the target page');

    assertBlockOwnership(v.document, v.pageId);
    const row = insertVersion(
      v.pageId,
      v.document,
      [expected.id, source.id],
      source.inputs,
      source.citations,
      operation === 'restore' ? 'restore' : 'edit',
      'user',
      null,
      source.language
    );
    const outcome = current.id === expected.id ? ('saved' as const) : ('conflict' as const);

    if (outcome === 'saved') publish(row.id);

    orm
      .insert(s.page_edit_receipts)
      .values({
        page_id: v.pageId,
        key: v.key,
        operation,
        intent,
        expected_version_id: expected.id,
        current_version_id: current.id,
        submitted_version_id: row.id,
        outcome
      })
      .run();

    return {
      outcome,
      replayed: false,
      expectedVersionId: expected.id,
      currentVersionId: current.id,
      submittedVersionId: row.id
    };
  }

  function save(v: z.infer<typeof e.saveSchema>) {
    return edit(v, 'save', JSON.stringify(intentHash(e.saveSchema, v)));
  }

  function restore(v: z.infer<typeof e.restoreSchema>) {
    const hash = JSON.stringify(intentHash(e.restoreSchema, v));
    const replay = replayEdit(v.pageId, v.key, 'restore', hash);

    if (replay) return replay;

    return edit(
      { ...v, document: version(v.restoreVersionId).document },
      'restore',
      hash,
      v.restoreVersionId
    );
  }

  function copySource(v: z.infer<typeof r.sourceCopySchema>) {
    required(
      orm
        .select()
        .from(s.source_extraction_revisions)
        .where(
          and(
            eq(s.source_extraction_revisions.source_id, v.sourceId),
            eq(s.source_extraction_revisions.revision, v.revision),
            eq(s.source_extraction_revisions.snapshot_id, v.snapshotId)
          )
        )
        .get()
    );

    return createResult({
      createKey: v.createKey,
      title: v.title,
      document: rekeyBlocks(content(v.snapshotId), v.createKey),
      inputs: [
        { kind: 'source', sourceId: v.sourceId, revision: v.revision, snapshotId: v.snapshotId }
      ],
      citations: [],
      projectId: v.projectId,
      noteId: v.noteId
    });
  }

  function archive(v: z.infer<typeof r.archiveSchema>) {
    aggregate(v.id);
    orm
      .update(s.pages)
      .set({ archived_at: v.archived ? now() : null, updated_at: now() })
      .where(eq(s.pages.id, v.id))
      .run();

    return page(v.id);
  }

  function projectMembership(v: z.infer<typeof r.projectLinkSchema>) {
    aggregate(v.pageId);
    required(orm.select().from(s.projects).where(eq(s.projects.id, v.projectId)).get());

    return { project_id: v.projectId, page_id: v.pageId };
  }

  return {
    attach,
    attachProject: (v: z.infer<typeof r.projectLinkSchema>) => {
      const membership = projectMembership(v);

      orm.insert(s.project_pages).values(membership).onConflictDoNothing().run();
    },
    detachProject: (v: z.infer<typeof r.projectLinkSchema>) => {
      const membership = projectMembership(v);

      orm
        .delete(s.project_pages)
        .where(
          and(
            eq(s.project_pages.project_id, membership.project_id),
            eq(s.project_pages.page_id, membership.page_id)
          )
        )
        .run();
    },
    create,
    createResult,
    replayEdit,
    save,
    restore,
    copySource,
    archive,
    updateMetadata: (v: z.infer<typeof r.metadataSchema>) => {
      const current = aggregate(v.id);

      if (current.title !== v.expectedTitle || current.description !== v.expectedDescription)
        invalid('Page metadata changed before save');

      orm
        .update(s.pages)
        .set({
          title: v.title,
          description: v.description,
          updated_at: now()
        })
        .where(eq(s.pages.id, v.id))
        .run();

      return page(v.id);
    },
    detach: (v: z.infer<typeof r.linkSchema>) => {
      aggregate(v.pageId);
      orm
        .delete(s.note_pages)
        .where(and(eq(s.note_pages.note_id, v.noteId), eq(s.note_pages.page_id, v.pageId)))
        .run();
    }
  };
}

// Generation

function pageGeneration(ctx: StoreContext) {
  const reads = pageReads(ctx);
  const revisions = pageRevisions(ctx);
  const evidence = pageEvidence(ctx);
  const editing = pageEditing(ctx);

  const orm = ctx.orm;
  const now = ctx.now;
  const { version, head } = reads;
  const { insertVersion, publish } = revisions;
  const { assertInput, assertCitations, assertBlockOwnership } = evidence;
  const { replayEdit, create } = editing;

  function publishGenerated(v: z.infer<typeof e.publishSchema>) {
    const hash = intentHash(e.publishSchema, v);
    const existing = reads.generationRequest(v.requestId);

    if (existing && existing.intent_hash !== hash)
      invalid('Generation request already has another intent');

    if (!existing) {
      v.inputs.forEach((i) => assertInput(i));
      assertCitations(v.citations);
      orm
        .insert(s.page_generation_requests)
        .values({
          id: v.requestId,
          page_id: v.pageId,
          expected_version_id: v.expectedVersionId,
          intent_hash: hash,
          created_at: now()
        })
        .run();
    }

    const replay = replayEdit(v.pageId, v.key, 'save', JSON.stringify(hash));

    if (replay) return replay;

    const base = version(v.expectedVersionId),
      current = required(head(v.pageId));

    if (base.pageId !== v.pageId || base.status !== 'published')
      invalid('Generation target requires published exact base');

    assertBlockOwnership(v.document, v.pageId);
    const row = insertVersion(
      v.pageId,
      v.document,
      [base.id],
      v.inputs,
      v.citations,
      v.operation,
      'agent',
      v.instruction,
      v.language
    );
    const outcome = current.id === base.id ? ('saved' as const) : ('conflict' as const);

    if (outcome === 'saved') publish(row.id);
    else
      orm
        .insert(s.page_proposals)
        .values({ request_id: v.requestId, base_version_id: base.id, proposed_version_id: row.id })
        .run();

    orm
      .update(s.page_generation_requests)
      .set({ result_version_id: row.id })
      .where(eq(s.page_generation_requests.id, v.requestId))
      .run();
    orm
      .insert(s.page_edit_receipts)
      .values({
        page_id: v.pageId,
        key: v.key,
        operation: 'save',
        intent: JSON.stringify(hash),
        expected_version_id: base.id,
        current_version_id: current.id,
        submitted_version_id: row.id,
        outcome
      })
      .run();

    return {
      outcome,
      replayed: false,
      expectedVersionId: base.id,
      currentVersionId: current.id,
      submittedVersionId: row.id
    };
  }

  function createGenerated(v: z.infer<typeof e.createGeneratedSchema>) {
    const hash = intentHash(e.createGeneratedSchema, v);
    const existing = reads.generationRequest(v.requestId);

    if (existing) {
      if (existing.intent_hash !== hash || existing.expected_version_id !== null)
        invalid('Generation request already has another publication intent');

      return {
        pageId: existing.page_id,
        version: reads.version(required(existing.result_version_id)),
        replayed: true
      };
    }

    const result = create(
      {
        createKey: 'generated:' + hash,
        title: v.title,
        document: v.document,
        inputs: v.inputs,
        citations: v.citations,
        projectId: v.projectId,
        noteId: v.noteId
      },
      v
    );
    const published = required(result.version);

    orm
      .insert(s.page_generation_requests)
      .values({
        id: v.requestId,
        page_id: result.id,
        expected_version_id: null,
        note_id: v.noteId ?? null,
        intent_hash: hash,
        result_version_id: published.id,
        created_at: now()
      })
      .run();

    return { pageId: result.id, version: published, replayed: false };
  }

  return { publishGenerated, createGenerated };
}

// History

function pageHistory(ctx: StoreContext) {
  const reads = pageReads(ctx);

  const orm = ctx.orm;
  const now = ctx.now;
  const { aggregate, liveVersion } = reads;

  function preview(
    pageId: PageId,
    keepLatest: number,
    deletion = false,
    versionId?: PageVersionId
  ) {
    aggregate(pageId);
    const all = orm
      .select()
      .from(s.page_versions)
      .where(eq(s.page_versions.page_id, pageId))
      .orderBy(desc(s.page_versions.number))
      .all();
    const published = all
      .filter((x) => x.status === 'published')
      .slice(0, keepLatest)
      .map((x) => x.id);
    const candidates = all.filter(
      (x) =>
        (versionId === undefined || x.id === versionId) &&
        (deletion || x.status === 'published') &&
        !published.includes(x.id) &&
        !orm.select().from(s.page_retirements).where(eq(s.page_retirements.version_id, x.id)).get()
    );
    const blockedVersionIds = candidates
      .filter((x) => {
        const dependency = orm
          .select()
          .from(s.page_inputs)
          .where(eq(s.page_inputs.page_version_id, x.id))
          .all()
          .some((i) => i.version_id === null || !all.some((v) => v.id === i.version_id));
        const proposal = orm
          .select()
          .from(s.page_proposals)
          .where(
            sql`${s.page_proposals.base_version_id}=${x.id} OR ${s.page_proposals.proposed_version_id}=${x.id}`
          )
          .get();
        const externalProposal =
          proposal !== undefined &&
          [proposal.base_version_id, proposal.proposed_version_id].some(
            (id) =>
              orm.select().from(s.page_versions).where(eq(s.page_versions.id, id)).get()
                ?.page_id !== pageId
          );
        const captured = orm.get(sql`
          SELECT 1 FROM ${s.note_context_pages} WHERE version_id=${x.id}
          UNION ALL
          SELECT 1 FROM ${s.page_transform_requests} r
          JOIN json_each(r.request, '$.studyNotes.inputs') j
          WHERE r.cancelled=0 AND r.result_version_id IS NULL
            AND json_extract(j.value, '$.kind')='page'
            AND json_extract(j.value, '$.versionId')=CAST(${x.id} AS TEXT)
          LIMIT 1
        `);

        return (
          captured ||
          orm
            .select()
            .from(s.citations)
            .where(
              sql`${s.citations.authored_version_id}=${x.id} OR ${s.citations.document_id}=${x.content_snapshot_id}`
            )
            .get() !== undefined ||
          dependency ||
          orm
            .select()
            .from(s.material_evidence_inputs)
            .where(eq(s.material_evidence_inputs.page_version_id, x.id))
            .get() !== undefined ||
          orm
            .select()
            .from(s.learning_practice_inputs)
            .where(eq(s.learning_practice_inputs.page_version_id, x.id))
            .get() !== undefined ||
          (proposal !== undefined && (!deletion || externalProposal))
        );
      })
      .map((x) => x.id);
    const versionIds = candidates.map((x) => x.id);
    const memberships = {
      notes: orm
        .select()
        .from(s.note_pages)
        .where(eq(s.note_pages.page_id, pageId))
        .all()
        .map((x) => [String(x.note_id), String(x.position)]),
      projects: orm
        .select()
        .from(s.project_pages)
        .where(eq(s.project_pages.page_id, pageId))
        .all()
        .map((x) => String(x.project_id))
    };
    const token = impactToken({
      memberships,
      pageId: String(pageId),
      keepLatest,
      deletion,
      ...(versionId === undefined ? {} : { versionId: String(versionId) }),
      versions: all.map((x) => [String(x.id), x.status]),
      blocked: blockedVersionIds.map(String),
      retired: all
        .filter((x) => !candidates.includes(x) && !published.includes(x.id))
        .map((x) => String(x.id))
    });

    return {
      pageId,
      token,
      versionIds,
      blockedVersionIds,
      semantics: 'retire_bodies_retain_identities' as const
    };
  }

  function retire(
    pageId: PageId,
    keepLatest: number,
    token: string,
    deletion = false,
    versionId?: PageVersionId
  ) {
    const result = preview(pageId, keepLatest, deletion, versionId);

    if (result.token !== token || result.blockedVersionIds.length)
      invalid('Retirement selection changed or has retained dependents');

    for (const id of result.versionIds) {
      const row = liveVersion(id);

      orm
        .insert(s.page_retirements)
        .values({ version_id: id, reason: deletion ? 'deletion' : 'history', created_at: now() })
        .run();
      orm
        .delete(s.page_citation_assessments)
        .where(eq(s.page_citation_assessments.version_id, id))
        .run();
      orm.delete(s.page_citations).where(eq(s.page_citations.version_id, id)).run();
      orm.delete(s.page_inputs).where(eq(s.page_inputs.version_id, id)).run();
      orm.delete(s.blocks).where(eq(s.blocks.document_id, row.content_snapshot_id)).run();
      orm
        .update(s.content_snapshots)
        .set({ meta: '{}' })
        .where(eq(s.content_snapshots.id, row.content_snapshot_id))
        .run();
    }

    if (deletion) {
      orm.delete(s.note_pages).where(eq(s.note_pages.page_id, pageId)).run();
      orm.delete(s.project_pages).where(eq(s.project_pages.page_id, pageId)).run();
      orm.insert(s.page_deletions).values({ page_id: pageId, created_at: now() }).run();
      orm
        .update(s.pages)
        .set({ title: '-', description: null })
        .where(eq(s.pages.id, pageId))
        .run();
      orm
        .update(s.page_versions)
        .set({ instruction: null, language: null })
        .where(eq(s.page_versions.page_id, pageId))
        .run();
      orm
        .delete(s.page_annotation_revisions)
        .where(eq(s.page_annotation_revisions.page_id, pageId))
        .run();
      const requests = s.page_transform_requests;

      orm
        .update(requests)
        .set({
          instruction: '',
          report: null,
          request: sql`CASE WHEN json_type(${requests.request},'$.merge')='object'
            THEN json_set(${requests.request},'$.title','-','$.merge.title','-','$.merge.instruction','')
            WHEN json_type(${requests.request},'$.studyNotes')='object'
            THEN json_set(${requests.request},'$.title','-','$.studyNotes.title','-','$.studyNotes.instruction','')
            ELSE json_set(${requests.request},'$.title','-') END`
        })
        .where(
          inArray(
            requests.result_version_id,
            orm
              .select({ id: s.page_versions.id })
              .from(s.page_versions)
              .where(eq(s.page_versions.page_id, pageId))
          )
        )
        .run();
    }

    return result;
  }

  return { preview, retire };
}

// Proposals

function pageProposals(ctx: StoreContext) {
  const reads = pageReads(ctx);
  const revisions = pageRevisions(ctx);
  const evidence = pageEvidence(ctx);
  const editing = pageEditing(ctx);

  const orm = ctx.orm;

  function proposal(v: z.infer<typeof e.proposalKeySchema>) {
    const row = required(
      orm.select().from(s.page_proposals).where(eq(s.page_proposals.request_id, v.requestId)).get()
    );
    const base = reads.liveVersion(row.base_version_id);

    reads.liveVersion(row.proposed_version_id);

    return {
      requestId: row.request_id,
      pageId: base.page_id,
      baseVersionId: row.base_version_id,
      proposedVersionId: row.proposed_version_id,
      currentVersionId: required(reads.head(base.page_id)).id
    };
  }

  function proposeGenerated(v: z.infer<typeof e.publishSchema>) {
    const hash = intentHash(e.publishSchema, v);
    const existing = reads.generationRequest(v.requestId);

    if (existing) {
      if (existing.intent_hash !== hash) invalid('Generation request already has another intent');

      return proposal(v);
    }

    const base = reads.version(v.expectedVersionId);

    if (base.pageId !== v.pageId || base.status !== 'published')
      invalid('Proposal requires the exact published target');

    v.inputs.forEach((i) => evidence.assertInput(i));
    evidence.assertCitations(v.citations);
    evidence.assertBlockOwnership(v.document, v.pageId);
    const proposed = revisions.insertVersion(
      v.pageId,
      v.document,
      [base.id],
      v.inputs,
      v.citations,
      v.operation,
      'agent',
      v.instruction,
      v.language
    );

    orm
      .insert(s.page_generation_requests)
      .values({
        id: v.requestId,
        page_id: v.pageId,
        expected_version_id: base.id,
        intent_hash: hash,
        created_at: ctx.now()
      })
      .run();
    orm
      .insert(s.page_proposals)
      .values({
        request_id: v.requestId,
        base_version_id: base.id,
        proposed_version_id: proposed.id
      })
      .run();
    orm
      .update(s.page_generation_requests)
      .set({ result_version_id: proposed.id })
      .where(eq(s.page_generation_requests.id, v.requestId))
      .run();

    return proposal(v);
  }

  type Application = z.infer<typeof e.applyProposalSchema> | z.infer<typeof e.keepProposalSchema>;

  function receipt(v: Application, operation: 'apply' | 'keep') {
    const intent = JSON.stringify(
      operation === 'apply'
        ? intentHash(e.applyProposalSchema, e.applyProposalSchema.parse(v))
        : intentHash(e.keepProposalSchema, e.keepProposalSchema.parse(v))
    );
    const existing = orm
      .select()
      .from(s.page_proposal_receipts)
      .where(eq(s.page_proposal_receipts.key, v.key))
      .get();

    if (
      existing &&
      (existing.request_id !== v.requestId ||
        existing.operation !== operation ||
        existing.intent !== intent)
    )
      invalid('Proposal key already has another intent');

    const p = required(
      orm.select().from(s.page_proposals).where(eq(s.page_proposals.request_id, v.requestId)).get()
    );

    return { intent, p, existing };
  }

  function outcome(
    p: typeof s.page_proposals.$inferSelect,
    row: typeof s.page_proposal_receipts.$inferSelect,
    replayed: boolean
  ) {
    return {
      requestId: p.request_id,
      outcome: row.outcome,
      baseVersionId: p.base_version_id,
      proposedVersionId: p.proposed_version_id,
      currentVersionId: row.current_version_id,
      resultVersionId: row.result_version_id,
      replayed
    };
  }

  function applyProposal(v: z.infer<typeof e.applyProposalSchema> & { relevantValid?: boolean }) {
    const { intent, p, existing } = receipt(v, 'apply');

    if (existing) return outcome(p, existing, true);

    const captured = proposal(v);
    const proposed = reads.version(p.proposed_version_id);
    const expected = reads.version(v.expectedVersionId);

    if (
      expected.pageId !== captured.pageId ||
      expected.status !== 'published' ||
      expected.id !== p.base_version_id
    )
      invalid('Application requires a published version of the exact target');

    assertIncomplete(v.requestId, 'apply');
    proposed.inputs.forEach((i) => evidence.assertInput(i));
    let result = null;

    if (v.relevantValid !== false && captured.currentVersionId === expected.id) {
      const row = revisions.insertVersion(
        captured.pageId,
        proposed.document,
        [expected.id, p.base_version_id],
        proposed.inputs,
        proposed.citations,
        'edit',
        'user',
        proposed.instruction,
        proposed.language
      );

      revisions.publish(row.id);
      result = row.id;
    }

    const row = orm
      .insert(s.page_proposal_receipts)
      .values({
        key: v.key,
        request_id: v.requestId,
        operation: 'apply',
        intent,
        outcome: result === null ? 'conflict' : 'applied',
        current_version_id: captured.currentVersionId,
        result_version_id: result
      })
      .returning()
      .get();

    return outcome(p, row, false);
  }

  function assertIncomplete(requestId: string, operation: 'apply' | 'keep') {
    const completed = orm
      .select()
      .from(s.page_proposal_receipts)
      .where(
        and(
          eq(s.page_proposal_receipts.request_id, requestId),
          eq(s.page_proposal_receipts.operation, operation)
        )
      )
      .all()
      .some((r) => r.result_version_id !== null);

    if (completed) invalid('Proposal operation already completed with another key');
  }

  function keepProposal(v: z.infer<typeof e.keepProposalSchema>) {
    const { intent, p, existing } = receipt(v, 'keep');

    if (existing) return outcome(p, existing, true);

    assertIncomplete(v.requestId, 'keep');
    const captured = proposal(v);
    const proposed = reads.version(p.proposed_version_id);
    const independent = editing.create(
      {
        createKey: 'proposal:' + intentHash(e.keepProposalSchema, v),
        title: v.title,
        document: rekeyBlocks(proposed.document, v.key),
        inputs: proposed.inputs,
        citations: proposed.citations
      },
      {
        operation: proposed.operation === 'translate' ? 'translate' : 'generate',
        instruction: proposed.instruction ?? 'Retained proposal',
        language: proposed.language
      }
    );
    const row = orm
      .insert(s.page_proposal_receipts)
      .values({
        key: v.key,
        request_id: v.requestId,
        operation: 'keep',
        intent,
        outcome: 'kept',
        current_version_id: captured.currentVersionId,
        result_version_id: required(independent.version).id
      })
      .returning()
      .get();

    return outcome(p, row, false);
  }

  function findProposalReceipt(v: Application & { operation: 'apply' | 'keep' }) {
    const { p, existing } = receipt(v, v.operation);

    return existing ? outcome(p, existing, true) : null;
  }

  return { proposal, proposeGenerated, applyProposal, keepProposal, findProposalReceipt };
}

// Generation requests

const transformIntentSchema = c.storedTransformRequestSchema.extend({
  noteId: c.noteIdSchema.nullable(),
  instruction: c.transformSnapshotSchema.shape.instruction
});

type TransformIntent = z.infer<typeof transformIntentSchema>;

type TransformChange = {
  requestId: string;
  eventId?: string;
  cancel: boolean;
  errorKind: TransformSnapshot['errorKind'];
};

type TransformMergeQuery = {
  projectId?: ProjectId;
  studyNotes?: boolean;
  pending: boolean;
  offset: number;
  limit: number;
};

function transformSnapshot(row: typeof requests.$inferSelect): TransformSnapshot {
  const request = decodeTransformRequest(row.request);

  if (request.contextRequestId !== row.context_request_id)
    throw new StudyError('invalid_input', 'Page generation capture identity is inconsistent');

  return c.transformSnapshotSchema.parse({
    ...request,
    id: row.id,
    noteId: row.note_id,
    instruction: row.instruction,
    eventId: row.event_id,
    cancelled: row.cancelled,
    errorKind: row.error_kind,
    resultVersionId: row.result_version_id,
    report: row.report === null ? null : decodeTransformReport(row.report)
  });
}

function pageTransforms(ctx: StoreContext) {
  const orm = ctx.orm;

  function transform({ requestId }: { requestId: string }) {
    const row = orm.select().from(requests).where(eq(requests.id, requestId)).get();

    if (!row) throw new StudyError('not_found', 'Page generation is unavailable');

    return transformSnapshot(row);
  }

  function findTransform(v: { requestId: string }) {
    return orm.select({ id: requests.id }).from(requests).where(eq(requests.id, v.requestId)).get()
      ? transform(v)
      : null;
  }

  function retireNoteRequests(v: { noteId: NoteId; contextIds: readonly string[] }) {
    const rows = orm
      .select()
      .from(requests)
      .where(
        or(eq(requests.note_id, v.noteId), inArray(requests.context_request_id, [...v.contextIds]))
      )
      .all();

    for (const row of rows)
      if (row.result_version_id === null)
        orm
          .update(requests)
          .set({ cancelled: true, error_kind: 'cancelled' })
          .where(eq(requests.id, row.id))
          .run();

    return rows.map((row) => row.id);
  }

  function requestTransform(input: TransformIntent) {
    const value = transformIntentSchema.parse(input);
    const requestId = `document/${value.contextRequestId}`;
    const hash = intentHash(transformIntentSchema, value);
    const existing = orm.select().from(requests).where(eq(requests.id, requestId)).get();

    if (existing && existing.intent_hash !== hash)
      throw new StudyError('invalid_input', 'Page request already has another intent');

    if (!existing)
      orm
        .insert(requests)
        .values({
          id: requestId,
          context_request_id: value.contextRequestId,
          note_id: value.noteId,
          request: encodeTransformRequest(value),
          intent_hash: hash,
          instruction: value.instruction,
          event_id: requestId,
          created_at: ctx.now()
        })
        .run();

    return { created: !existing, request: transform({ requestId }) };
  }

  function finishTransform(
    value: z.infer<typeof c.transformPublicationSchema> & { versionId: PageVersionId }
  ) {
    const existing = transform(value);
    const hash = intentHash(c.transformPublicationSchema, {
      ...value,
      citations: [...value.citations].sort((a, b) => a.marker - b.marker)
    });
    const committed = orm
      .select({ hash: requests.result_hash })
      .from(requests)
      .where(eq(requests.id, value.requestId))
      .get();

    if (existing.resultVersionId !== null && committed?.hash !== hash)
      throw new StudyError('invalid_input', 'Page result differs from its publication receipt');

    if (existing.cancelled || existing.eventId !== value.generationEventId)
      throw new StudyError('cancelled', 'Page generation is inactive');

    if (existing.resultVersionId !== null && existing.resultVersionId !== value.versionId)
      throw new StudyError('invalid_input', 'Page generation already published');

    orm
      .update(requests)
      .set({
        result_version_id: value.versionId,
        result_hash: hash,
        report: encodeTransformReport(value.report),
        error_kind: null
      })
      .where(eq(requests.id, value.requestId))
      .run();

    return transform(value);
  }

  function changeTransform(value: TransformChange) {
    const existing = transform(value);

    if (existing.resultVersionId !== null) return existing;

    orm
      .update(requests)
      .set({
        event_id: value.eventId ?? existing.eventId,
        cancelled: value.cancel || existing.cancelled,
        error_kind: value.errorKind
      })
      .where(eq(requests.id, value.requestId))
      .run();

    return transform(value);
  }

  function merges({ projectId, studyNotes, pending, offset, limit }: TransformMergeQuery) {
    const requestKey = studyNotes ? '$.studyNotes' : '$.merge';
    const scope = and(
      isNull(requests.note_id),
      eq(requests.cancelled, false),
      sql`json_type(${requests.request}, ${requestKey}) = 'object'`,
      projectId === undefined
        ? undefined
        : sql`json_extract(${requests.request}, ${requestKey + '.projectId'}) = ${String(projectId)}`
    );

    return orm
      .select()
      .from(requests)
      .where(
        and(
          scope,
          pending
            ? isNull(requests.result_version_id)
            : sql`${requests.result_version_id} IS NOT NULL`
        )
      )
      .orderBy(desc(requests.created_at), desc(requests.id))
      .offset(offset)
      .limit(limit)
      .all()
      .map(transformSnapshot);
  }

  function bodyCorrelations(ids: readonly PageVersionId[]) {
    return ids.length
      ? orm
          .all<{ id: string }>(
            sql`
              SELECT id FROM page_transform_requests WHERE result_version_id IN ${ids}
              UNION SELECT id FROM page_generation_requests WHERE result_version_id IN ${ids}
            `
          )
          .map((row) => row.id)
      : [];
  }

  return {
    transform,
    findTransform,
    retireNoteRequests,
    requestTransform,
    finishTransform,
    changeTransform,
    merges,
    bodyCorrelations
  };
}

// Note membership and backup

function pageMembership(ctx: StoreContext) {
  const orm = ctx.orm;
  const reads = pageReads(ctx);

  function assertInNote({ id, noteId }: { id: PageId; noteId?: NoteId }) {
    if (
      noteId !== undefined &&
      !orm
        .select({ id: s.note_pages.page_id })
        .from(s.note_pages)
        .where(
          and(
            eq(s.note_pages.page_id, id),
            eq(s.note_pages.note_id, noteId),
            sql`${s.note_pages.archived_at} IS NULL`
          )
        )
        .get()
    )
      throw new StudyError('not_found', 'Page is not in this note');
  }

  function archiveNote(v: { pageId: PageId; noteId: NoteId; archivedAt: bigint | null }) {
    const changed = orm
      .update(s.note_pages)
      .set({ archived_at: v.archivedAt })
      .where(
        and(
          eq(s.note_pages.page_id, v.pageId),
          eq(s.note_pages.note_id, v.noteId),
          sql`NOT EXISTS(SELECT 1 FROM page_deletions d WHERE d.page_id=${s.note_pages.page_id})`
        )
      )
      .returning({ id: s.note_pages.page_id })
      .get();

    if (!changed) throw new StudyError('not_found', 'Note item is unavailable');
  }

  function assertAnnotationRecord(row: typeof s.page_annotation_revisions.$inferSelect) {
    const item = decodeStored(c.annotationSchema, row.payload);

    if (
      item.id !== row.annotation_id ||
      item.revision !== row.revision ||
      item.target.pageId !== row.page_id ||
      item.target.range.versionId !== row.version_id ||
      item.target.range.snapshotId !== row.snapshot_id
    )
      throw new StudyError('invalid_input', 'Backup annotation identity is inconsistent');
  }

  function validateBackup() {
    if (
      orm.get(
        sql`SELECT 1 FROM note_context_pages c JOIN page_retirements r ON r.version_id=c.version_id LIMIT 1`
      )
    )
      throw new StudyError('invalid_input', 'Captured authored input has been retired');

    for (const row of orm.select().from(s.page_transform_requests).all()) transformSnapshot(row);

    for (const row of orm.select().from(s.page_versions).all())
      if (
        !orm
          .select()
          .from(s.page_retirements)
          .where(eq(s.page_retirements.version_id, row.id))
          .get()
      )
        reads.version(row.id);

    for (const row of orm.select().from(s.page_annotation_revisions).all())
      assertAnnotationRecord(row);

    for (const row of orm.select().from(s.page_citation_assessments).all())
      decodeStored(c.assessmentSchema, row.payload);

    return true;
  }

  return { assertInNote, archiveNote, validateBackup };
}

function pageStore(ctx: StoreContext) {
  return {
    ...pageReads(ctx),
    ...pageEditing(ctx),
    ...pageHistory(ctx),
    ...pageGeneration(ctx),
    ...pageProposals(ctx),
    ...pageTransforms(ctx),
    ...pageMembership(ctx)
  };
}

export type PageStore = ReturnType<typeof pageStore>;

/** Drizzle access for authored pages, their versions, provenance, proposals and generation requests. */
@Injectable()
export class PagesRepository {
  constructor(private readonly clock: Clock) {}

  on(tx: Transaction): PageStore {
    return pageStore({ orm: tx.orm, now: () => this.clock.unixSeconds() });
  }
}
