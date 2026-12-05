import * as c from '@study/contracts';
import * as r from '@study/contracts';
import {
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
  PageCitation,
  PageId,
  PageVersion,
  PageVersionId
} from '@study/contracts';
import type { z } from 'zod';

import type { Transaction } from '../core/database/database.service.ts';
import * as s from '../core/database/index.ts';
import { and, asc, desc, eq, inArray, isNull, lt, sql } from '../core/database/index.ts';
import { validRange } from './decoders/range.decoder.ts';

export type StoreContext = { orm: Transaction['orm']; now: () => bigint };

export function required<T>(value: T | undefined | null): T {
  if (value == null) throw new StudyError('not_found', 'Page resource not found');

  return value;
}

export function invalid(message: string): never {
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

export function pageReads(ctx: StoreContext) {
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
      .map((x) =>
        c.pageCitationSchema.parse({
          marker: Number(x.marker),
          input: inputValue(required(inputs.find((i) => i.id === x.input_id))),
          anchor: JSON.parse(x.anchor),
          target: x.target === null ? null : JSON.parse(x.target),
          quote: x.quote
        })
      );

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

export function pageEvidence(ctx: StoreContext) {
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

export function pageRevisions(ctx: StoreContext) {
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
