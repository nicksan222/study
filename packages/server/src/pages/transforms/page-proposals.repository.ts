import * as e from '@study/server/api';
import type { z } from 'zod';

import * as s from '#core/database/index';
import { and, eq } from '#core/database/index';

import {
  invalid,
  pageReads,
  pageEvidence,
  pageRevisions
} from '../content/page-content.repository.ts';
import type { StoreContext } from '../content/page-content.repository.types.ts';
import { rekeyBlocks, pageEditing } from '../content/page-editing.repository.ts';
import { intentHash } from '../decoders/intent.decoder.ts';
import { pageResource } from '../support/page-resource.ts';

// Proposals

export function pageProposals(ctx: StoreContext) {
  const reads = pageReads(ctx);
  const revisions = pageRevisions(ctx);
  const evidence = pageEvidence(ctx);
  const editing = pageEditing(ctx);

  const orm = ctx.orm;

  async function proposal(v: z.infer<typeof e.proposalKeySchema>) {
    const row = pageResource.of(
      await orm
        .select()
        .from(s.page_proposals)
        .where(eq(s.page_proposals.request_id, v.requestId))
        .get()
    );
    const base = await reads.liveVersion(row.base_version_id);

    await reads.liveVersion(row.proposed_version_id);

    return {
      requestId: row.request_id,
      pageId: base.page_id,
      baseVersionId: row.base_version_id,
      proposedVersionId: row.proposed_version_id,
      currentVersionId: pageResource.of(await reads.head(base.page_id)).id
    };
  }

  async function proposeGenerated(v: z.infer<typeof e.publishSchema>) {
    const hash = intentHash(e.publishSchema, v);
    const existing = await reads.generationRequest(v.requestId);

    if (existing) {
      if (existing.intent_hash !== hash) invalid('Generation request already has another intent');

      return proposal(v);
    }

    const base = await reads.version(v.expectedVersionId);

    if (base.pageId !== v.pageId || base.status !== 'published')
      invalid('Proposal requires the exact published target');

    for (const input of v.inputs) await evidence.assertInput(input);

    await evidence.assertCitations(v.citations);
    await evidence.assertBlockOwnership(v.document, v.pageId);
    const proposed = await revisions.insertVersion(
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

    await orm
      .insert(s.page_generation_requests)
      .values({
        id: v.requestId,
        page_id: v.pageId,
        expected_version_id: base.id,
        intent_hash: hash,
        created_at: ctx.now()
      })
      .run();
    await orm
      .insert(s.page_proposals)
      .values({
        request_id: v.requestId,
        base_version_id: base.id,
        proposed_version_id: proposed.id
      })
      .run();
    await orm
      .update(s.page_generation_requests)
      .set({ result_version_id: proposed.id })
      .where(eq(s.page_generation_requests.id, v.requestId))
      .run();

    return proposal(v);
  }

  type Application = z.infer<typeof e.applyProposalSchema> | z.infer<typeof e.keepProposalSchema>;

  async function receipt(v: Application, operation: 'apply' | 'keep') {
    const intent = JSON.stringify(
      operation === 'apply'
        ? intentHash(e.applyProposalSchema, e.applyProposalSchema.parse(v))
        : intentHash(e.keepProposalSchema, e.keepProposalSchema.parse(v))
    );
    const existing = await orm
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

    const p = pageResource.of(
      await orm
        .select()
        .from(s.page_proposals)
        .where(eq(s.page_proposals.request_id, v.requestId))
        .get()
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

  async function applyProposal(
    v: z.infer<typeof e.applyProposalSchema> & { relevantValid?: boolean }
  ) {
    const { intent, p, existing } = await receipt(v, 'apply');

    if (existing) return outcome(p, existing, true);

    const captured = await proposal(v);
    const proposed = await reads.version(p.proposed_version_id);
    const expected = await reads.version(v.expectedVersionId);

    if (
      expected.pageId !== captured.pageId ||
      expected.status !== 'published' ||
      expected.id !== p.base_version_id
    )
      invalid('Application requires a published version of the exact target');

    await assertIncomplete(v.requestId, 'apply');

    for (const input of proposed.inputs) await evidence.assertInput(input);

    let result = null;

    if (v.relevantValid !== false && captured.currentVersionId === expected.id) {
      const row = await revisions.insertVersion(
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

      await revisions.publish(row.id);
      result = row.id;
    }

    const row = await orm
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

  async function assertIncomplete(requestId: string, operation: 'apply' | 'keep') {
    const completed = (
      await orm
        .select()
        .from(s.page_proposal_receipts)
        .where(
          and(
            eq(s.page_proposal_receipts.request_id, requestId),
            eq(s.page_proposal_receipts.operation, operation)
          )
        )
        .all()
    ).some((r) => r.result_version_id !== null);

    if (completed) invalid('Proposal operation already completed with another key');
  }

  async function keepProposal(v: z.infer<typeof e.keepProposalSchema>) {
    const { intent, p, existing } = await receipt(v, 'keep');

    if (existing) return outcome(p, existing, true);

    await assertIncomplete(v.requestId, 'keep');
    const captured = await proposal(v);
    const proposed = await reads.version(p.proposed_version_id);
    const independent = await editing.create(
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
    const row = await orm
      .insert(s.page_proposal_receipts)
      .values({
        key: v.key,
        request_id: v.requestId,
        operation: 'keep',
        intent,
        outcome: 'kept',
        current_version_id: captured.currentVersionId,
        result_version_id: pageResource.of(independent.version).id
      })
      .returning()
      .get();

    return outcome(p, row, false);
  }

  async function findProposalReceipt(v: Application & { operation: 'apply' | 'keep' }) {
    const { p, existing } = await receipt(v, v.operation);

    return existing ? outcome(p, existing, true) : null;
  }

  return { proposal, proposeGenerated, applyProposal, keepProposal, findProposalReceipt };
}
