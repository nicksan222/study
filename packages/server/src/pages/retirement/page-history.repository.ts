import * as s from '#core/database/index';
import { desc, eq, inArray, sql } from '#core/database/index';
import { filterAsync } from '#core/database/sequence.service';
import { jsonDigest } from '#core/workflows/schema-json.service';

import type { PageId, PageVersionId } from '../../api/ids.ts';
import { invalid, pageReads } from '../content/page-content.repository.ts';
import type { StoreContext } from '../content/page-content.repository.types.ts';

// History

export function pageHistory(ctx: StoreContext) {
  const reads = pageReads(ctx);

  const orm = ctx.orm;
  const now = ctx.now;
  const { aggregate, liveVersion } = reads;

  async function preview(
    pageId: PageId,
    keepLatest: number,
    deletion = false,
    versionId?: PageVersionId
  ) {
    await aggregate(pageId);
    const all = await orm
      .select({
        id: s.page_versions.id,
        status: s.page_versions.status,
        content_snapshot_id: s.page_versions.content_snapshot_id,
        retiredVersionId: s.page_retirements.version_id
      })
      .from(s.page_versions)
      .leftJoin(s.page_retirements, eq(s.page_retirements.version_id, s.page_versions.id))
      .where(eq(s.page_versions.page_id, pageId))
      .orderBy(desc(s.page_versions.number))
      .all();
    const pageVersionIds = new Set(all.map((x) => x.id));
    const published = all
      .filter((x) => x.status === 'published')
      .slice(0, keepLatest)
      .map((x) => x.id);
    const candidates = all.filter(
      (x) =>
        (versionId === undefined || x.id === versionId) &&
        (deletion || x.status === 'published') &&
        !published.includes(x.id) &&
        x.retiredVersionId === null
    );
    const blockedVersionIds = (
      await filterAsync(candidates, async (x) => {
        const dependency = (
          await orm
            .select()
            .from(s.page_inputs)
            .where(eq(s.page_inputs.page_version_id, x.id))
            .all()
        ).some((i) => i.version_id === null || !pageVersionIds.has(i.version_id));
        const proposal = await orm
          .select()
          .from(s.page_proposals)
          .where(
            sql`${s.page_proposals.base_version_id}=${x.id} OR ${s.page_proposals.proposed_version_id}=${x.id}`
          )
          .get();
        const externalProposal =
          proposal !== undefined &&
          [proposal.base_version_id, proposal.proposed_version_id].some(
            (id) => !pageVersionIds.has(id)
          );
        const captured = await orm.get(sql`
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
          captured !== undefined ||
          (await orm
            .select()
            .from(s.citations)
            .where(
              sql`${s.citations.authored_version_id}=${x.id} OR ${s.citations.document_id}=${x.content_snapshot_id}`
            )
            .get()) !== undefined ||
          dependency ||
          (await orm
            .select()
            .from(s.material_evidence_inputs)
            .where(eq(s.material_evidence_inputs.page_version_id, x.id))
            .get()) !== undefined ||
          (await orm
            .select()
            .from(s.learning_practice_inputs)
            .where(eq(s.learning_practice_inputs.page_version_id, x.id))
            .get()) !== undefined ||
          (proposal !== undefined && (!deletion || externalProposal))
        );
      })
    ).map((x) => x.id);
    const versionIds = candidates.map((x) => x.id);
    const memberships = {
      notes: (
        await orm.select().from(s.note_pages).where(eq(s.note_pages.page_id, pageId)).all()
      ).map((x) => [String(x.note_id), String(x.position)]),
      projects: (
        await orm.select().from(s.project_pages).where(eq(s.project_pages.page_id, pageId)).all()
      ).map((x) => String(x.project_id))
    };
    const token = jsonDigest({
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

  async function retire(
    pageId: PageId,
    keepLatest: number,
    token: string,
    deletion = false,
    versionId?: PageVersionId
  ) {
    const result = await preview(pageId, keepLatest, deletion, versionId);

    if (result.token !== token || result.blockedVersionIds.length)
      invalid('Retirement selection changed or has retained dependents');

    for (const id of result.versionIds) {
      const row = await liveVersion(id);

      await orm
        .insert(s.page_retirements)
        .values({ version_id: id, reason: deletion ? 'deletion' : 'history', created_at: now() })
        .run();
      await orm
        .delete(s.page_citation_assessments)
        .where(eq(s.page_citation_assessments.version_id, id))
        .run();
      await orm.delete(s.page_citations).where(eq(s.page_citations.version_id, id)).run();
      await orm.delete(s.page_inputs).where(eq(s.page_inputs.version_id, id)).run();
      await orm.delete(s.blocks).where(eq(s.blocks.document_id, row.content_snapshot_id)).run();
      await orm
        .update(s.content_snapshots)
        .set({ meta: '{}' })
        .where(eq(s.content_snapshots.id, row.content_snapshot_id))
        .run();
    }

    if (deletion) {
      await orm.delete(s.note_pages).where(eq(s.note_pages.page_id, pageId)).run();
      await orm.delete(s.project_pages).where(eq(s.project_pages.page_id, pageId)).run();
      await orm.insert(s.page_deletions).values({ page_id: pageId, created_at: now() }).run();
      await orm
        .update(s.pages)
        .set({ title: '-', description: null })
        .where(eq(s.pages.id, pageId))
        .run();
      await orm
        .update(s.page_versions)
        .set({ instruction: null, language: null })
        .where(eq(s.page_versions.page_id, pageId))
        .run();
      await orm
        .delete(s.page_annotation_revisions)
        .where(eq(s.page_annotation_revisions.page_id, pageId))
        .run();
      const requests = s.page_transform_requests;

      await orm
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
