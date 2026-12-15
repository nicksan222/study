import * as e from '@study/server/api';
import * as r from '@study/server/api';
import { blockIdSchema, documentSchema } from '@study/server/api';
import { CryptoHasher } from 'bun';
import type { z } from 'zod';

import * as s from '#core/database/index';
import { and, desc, eq } from '#core/database/index';

import type { PageId } from '../../api/ids.ts';
import { intentHash } from '../decoders/intent.decoder.ts';
import type { Page, PageVersion } from '../entities/page.entity.ts';
import { pageResource } from '../support/page-resource.ts';
import { invalid, pageReads, pageEvidence, pageRevisions } from './page-content.repository.ts';
import type { StoreContext } from './page-content.repository.types.ts';
import type { GeneratedMetadata } from './page-editing.repository.types.ts';

// Editing

function creationMetadata(
  generated?: GeneratedMetadata
): Pick<PageVersion, 'operation' | 'creator' | 'instruction' | 'language'> {
  if (generated) return { ...generated, creator: 'agent' };

  return { operation: 'original', creator: 'user', instruction: null, language: null };
}

/** Derive stable block identities from a key so idempotent copies stay deterministic. */
export function rekeyBlocks(document: z.infer<typeof documentSchema>, key: string) {
  return {
    ...document,
    blocks: document.blocks.map((b) => ({
      ...b,
      id: blockIdSchema.parse(new CryptoHasher('sha256').update(key + ':' + b.id).digest('hex'))
    }))
  };
}

export function pageEditing(ctx: StoreContext) {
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
      current = pageResource.of(head(v.pageId));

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
    pageResource.of(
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
    pageResource.of(orm.select().from(s.projects).where(eq(s.projects.id, v.projectId)).get());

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

export function pageGeneration(ctx: StoreContext) {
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
      current = pageResource.of(head(v.pageId));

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
        version: reads.version(pageResource.of(existing.result_version_id)),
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
    const published = pageResource.of(result.version);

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
