import * as c from '@study/server/api';
import {
  blockSchema,
  decodeBlockContent,
  documentSchema,
  encodeBlockContent
} from '@study/server/api';
import type { Block } from '@study/server/api';
import type { z } from 'zod';

import * as s from '#core/database/index';
import {
  and,
  asc,
  count as countRows,
  desc,
  eq,
  exists,
  inArray,
  isNotNull,
  isNull,
  lt,
  notExists
} from '#core/database/index';

import type { ContentSnapshotId, PageId, PageVersionId } from '../../api/ids.ts';
import type { CountPagesInput, ListPagesInput, ListVersionsInput } from '../dto/list-pages.dto.ts';
import type { ExactPageInput, PageCitation, PageVersion } from '../entities/page.entity.ts';
import * as featureErrors from '../errors.ts';
import { pageResource } from '../support/page-resource.ts';
import { validRange } from './decoders/range.decoder.ts';
import type { StoreContext } from './page-content.repository.types.ts';

export function invalid(message: string): never {
  throw featureErrors.invalidInput(message);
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

  async function aggregate(id: PageId) {
    if (await orm.select().from(s.page_deletions).where(eq(s.page_deletions.page_id, id)).get())
      throw featureErrors.pageDeleted();

    return pageResource.of(await orm.select().from(s.pages).where(eq(s.pages.id, id)).get());
  }

  async function liveVersion(id: PageVersionId) {
    if (
      await orm.select().from(s.page_retirements).where(eq(s.page_retirements.version_id, id)).get()
    )
      throw featureErrors.pageVersionBodyRetired();

    const v = pageResource.of(
      await orm.select().from(s.page_versions).where(eq(s.page_versions.id, id)).get()
    );

    await aggregate(v.page_id);

    return v;
  }

  async function content(id: ContentSnapshotId) {
    const snapshot = pageResource.of(
      await orm.select().from(s.content_snapshots).where(eq(s.content_snapshots.id, id)).get()
    );
    const blocks = (
      await orm
        .select()
        .from(s.blocks)
        .where(eq(s.blocks.document_id, id))
        .orderBy(asc(s.blocks.ordinal))
        .all()
    ).map(storedBlock);

    return documentSchema.parse({ blocks, meta: JSON.parse(snapshot.meta) });
  }

  function inputValue(i: typeof s.page_inputs.$inferSelect): ExactPageInput {
    if (i.page_version_id !== null) return { kind: 'page', versionId: i.page_version_id };

    if (i.source_id !== null)
      return {
        kind: 'source',
        sourceId: i.source_id,
        revision: pageResource.of(i.source_revision),
        snapshotId: i.source_snapshot_id
      };

    if (i.exact_message_version_id !== null)
      return { kind: 'message', versionId: i.exact_message_version_id };

    throw featureErrors.invalidInput('Exact authored input identity is missing');
  }

  async function version(id: PageVersionId): Promise<PageVersion> {
    const v = await liveVersion(id);
    const inputs = await orm
      .select()
      .from(s.page_inputs)
      .where(eq(s.page_inputs.version_id, id))
      .orderBy(asc(s.page_inputs.position))
      .all();
    const citations = (
      await orm
        .select()
        .from(s.page_citations)
        .where(eq(s.page_citations.version_id, id))
        .orderBy(asc(s.page_citations.marker))
        .all()
    ).map((x) =>
      c.pageCitationSchema.parse({
        marker: Number(x.marker),
        input: inputValue(pageResource.of(inputs.find((i) => i.id === x.input_id))),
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
      parents: (
        await orm
          .select()
          .from(s.page_version_parents)
          .where(eq(s.page_version_parents.version_id, id))
          .all()
      ).map((p) => p.parent_version_id),
      inputs: inputs.map(inputValue),
      unavailableInputs: inputs
        .filter(
          (input) => input.exact_message_version_id !== null && input.message_version_id === null
        )
        .map(inputValue),
      citations,
      document: await content(v.content_snapshot_id)
    };
  }

  async function head(id: PageId) {
    return await orm.query.page_versions.findFirst({
      columns: { id: true, content_snapshot_id: true },
      where: { page_id: id, status: 'published', retirement: false },
      orderBy: { number: 'desc' }
    });
  }

  async function sections(snapshotId: ContentSnapshotId | undefined) {
    if (snapshotId === undefined) return 0;

    const row = await orm
      .select({ n: countRows() })
      .from(s.blocks)
      .where(and(eq(s.blocks.document_id, snapshotId), eq(s.blocks.kind, 'heading')))
      .get();

    return row?.n ?? 0;
  }

  async function summary(id: PageId) {
    const a = await aggregate(id);
    const published = await head(id);

    return {
      id: a.id,
      projectIds: (
        await orm
          .select()
          .from(s.project_pages)
          .where(eq(s.project_pages.page_id, a.id))
          .orderBy(asc(s.project_pages.project_id))
          .all()
      ).map((x) => x.project_id),
      title: a.title,
      description: a.description,
      createdAt: a.created_at,
      updatedAt: a.updated_at,
      archivedAt: a.archived_at,
      headVersionId: published?.id ?? null,
      sections: await sections(published?.content_snapshot_id)
    };
  }

  async function page(id: PageId) {
    const a = await summary(id);

    return { ...a, version: a.headVersionId === null ? null : await version(a.headVersionId) };
  }

  const pageFilters = (v: CountPagesInput) =>
    and(
      v.archived ? isNotNull(s.pages.archived_at) : isNull(s.pages.archived_at),
      notExists(
        orm
          .select({ id: s.page_deletions.page_id })
          .from(s.page_deletions)
          .where(eq(s.page_deletions.page_id, s.pages.id))
      ),
      v.projectId === undefined
        ? undefined
        : exists(
            orm
              .select({ id: s.project_pages.page_id })
              .from(s.project_pages)
              .where(
                and(
                  eq(s.project_pages.page_id, s.pages.id),
                  eq(s.project_pages.project_id, v.projectId)
                )
              )
          ),
      v.noteId === undefined
        ? undefined
        : exists(
            orm
              .select({ id: s.note_pages.page_id })
              .from(s.note_pages)
              .where(
                and(
                  eq(s.note_pages.page_id, s.pages.id),
                  eq(s.note_pages.note_id, v.noteId),
                  isNull(s.note_pages.archived_at)
                )
              )
          )
    );

  async function count(v: CountPagesInput) {
    const retiredVersion = orm
      .select({ id: s.page_retirements.version_id })
      .from(s.page_retirements)
      .where(eq(s.page_retirements.version_id, s.page_versions.id));
    const publishedVersion = orm
      .select({ id: s.page_versions.id })
      .from(s.page_versions)
      .where(
        and(
          eq(s.page_versions.page_id, s.pages.id),
          eq(s.page_versions.status, 'published'),
          notExists(retiredVersion)
        )
      );

    return pageResource.of(
      await orm
        .select({ count: countRows().mapWith(BigInt) })
        .from(s.pages)
        .where(and(pageFilters(v), exists(publishedVersion)))
        .get()
    ).count;
  }

  async function pages(v: ListPagesInput) {
    const rows = await orm
      .select()
      .from(s.pages)
      .where(and(pageFilters(v), v.cursor === undefined ? undefined : lt(s.pages.id, v.cursor)))
      .orderBy(desc(s.pages.id))
      .limit(v.limit + 1)
      .all();

    return {
      items: await Array.fromAsync(rows.slice(0, v.limit), async (x) => summary(x.id)),
      nextCursor: rows.length > v.limit ? pageResource.of(rows[v.limit - 1]).id : null
    };
  }

  async function versions(v: ListVersionsInput) {
    await aggregate(v.pageId);
    const cursorNumber =
      v.cursor === undefined
        ? undefined
        : orm
            .select({ number: s.page_versions.number })
            .from(s.page_versions)
            .where(and(eq(s.page_versions.page_id, v.pageId), eq(s.page_versions.id, v.cursor)));
    const rows = await orm.query.page_versions.findMany({
      columns: { id: true },
      where: {
        page_id: v.pageId,
        retirement: false,
        ...(cursorNumber === undefined
          ? {}
          : { RAW: (candidate: typeof s.page_versions) => lt(candidate.number, cursorNumber) })
      },
      orderBy: { number: 'desc' },
      limit: v.limit + 1
    });

    return {
      items: await Array.fromAsync(rows.slice(0, v.limit), async (x) => version(x.id)),
      nextCursor: rows.length > v.limit ? pageResource.of(rows[v.limit - 1]).id : null
    };
  }

  async function generationRequest(id: string) {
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

  async function assertMessage(
    i: Extract<ExactPageInput, { kind: 'message' }>,
    inherited: boolean
  ) {
    const row = await orm
      .select()
      .from(s.message_versions)
      .where(eq(s.message_versions.id, i.versionId))
      .get();

    if (!row && inherited) return;

    if (pageResource.of(row).status !== 'complete') invalid('Message input must be complete');
  }

  async function assertSource(i: Extract<ExactPageInput, { kind: 'source' }>) {
    pageResource.of(
      await orm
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
      const snap = pageResource.of(
        await orm
          .select()
          .from(s.content_snapshots)
          .where(eq(s.content_snapshots.id, i.snapshotId))
          .get()
      );

      if (snap.source_id !== i.sourceId) invalid('Input extraction belongs to another source');

      pageResource.of(
        await orm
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

  async function assertInput(i: ExactPageInput, inherited = false) {
    switch (i.kind) {
      case 'page':
        if ((await version(i.versionId)).status !== 'published')
          invalid('Page input must be published');

        return;
      case 'message':
        return assertMessage(i, inherited);
      case 'source':
        return assertSource(i);
    }
  }

  async function assertCitations(citations: readonly PageCitation[]) {
    for (const citation of citations) {
      if (citation.target === null) continue;

      const input = citation.input;
      const body =
        input.kind === 'page'
          ? (await version(input.versionId)).document
          : input.kind === 'source' && input.snapshotId !== null
            ? await content(input.snapshotId)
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

  async function insertEvidence(
    id: PageVersionId,
    inputs: readonly ExactPageInput[],
    citations: readonly PageCitation[],
    allowUnavailableMessages = false
  ) {
    const equivalence = sameInput;

    if (inputs.some((x, i) => inputs.slice(0, i).some((y) => equivalence(x, y))))
      invalid('Duplicate exact inputs');

    const rows = await Array.fromAsync(inputs, async (i, position) => {
      await assertInput(i, allowUnavailableMessages);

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
            (await orm
              .select()
              .from(s.message_versions)
              .where(eq(s.message_versions.id, i.versionId))
              .get())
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

      await orm
        .insert(s.page_citations)
        .values({
          version_id: id,
          marker: BigInt(x.marker),
          input_id: pageResource.of(rows[at]).id,
          anchor: JSON.stringify(x.anchor),
          target: x.target === null ? null : JSON.stringify(x.target),
          quote: x.quote
        })
        .run();
    }
  }

  async function assertBlockOwnership(body: z.infer<typeof documentSchema>, owner?: PageId) {
    const ids = body.blocks.map((b) => b.id);

    if (!ids.length) return;

    const existing = await orm
      .select({ pageId: s.page_versions.page_id })
      .from(s.blocks)
      .innerJoin(s.page_versions, eq(s.blocks.document_id, s.page_versions.content_snapshot_id))
      .where(inArray(s.blocks.editing_id, ids))
      .all();

    if (existing.some((x) => owner === undefined || x.pageId !== owner))
      invalid('Editing identities belong to another page');

    if (
      owner === undefined &&
      (await orm.select().from(s.blocks).where(inArray(s.blocks.editing_id, ids)).get())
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

  async function insertVersion(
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
    await aggregate(pageId);
    c.authoredContentSchema.parse(body);

    for (const block of body.blocks) {
      if (block.content.type !== 'image') continue;

      const image = await orm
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
    const snapshot = await orm
      .insert(s.content_snapshots)
      .values({
        extractor_version: BigInt(body.meta.extractorVersion),
        meta: JSON.stringify(body.meta),
        created_at: time
      })
      .returning()
      .get();

    for (const [i, b] of body.blocks.entries()) {
      await orm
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
    }

    const last = await orm
      .select()
      .from(s.page_versions)
      .where(eq(s.page_versions.page_id, pageId))
      .orderBy(desc(s.page_versions.number))
      .get();
    const row = await orm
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
      await orm
        .insert(s.page_version_parents)
        .values({ version_id: row.id, parent_version_id: id, page_id: pageId })
        .run();

    await insertEvidence(row.id, inputs, citations, true);

    return row;
  }

  async function publish(id: PageVersionId) {
    const v = await liveVersion(id);

    await orm
      .update(s.page_versions)
      .set({ status: 'published', published_at: now() })
      .where(eq(s.page_versions.id, id))
      .run();
    await orm.update(s.pages).set({ updated_at: now() }).where(eq(s.pages.id, v.page_id)).run();
  }

  return { insertVersion, publish };
}
