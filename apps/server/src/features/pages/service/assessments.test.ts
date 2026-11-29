/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises authored Page assessments behavior through real persistence              │
 * │ boundaries.                                                                              │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies native authored assessments retain exact judgments, reject foreign passages,  │
 * │   paginate and become stale independently of evidence availability.                      │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses isolated SQLite fixtures and real service dependencies; never opens live user data. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { plainBlock } from '@study/contracts';
import { test } from '@study/testing';

const body = (text: string) => ({
  blocks: [plainBlock('paragraph', text, { type: 'authored' })],
  meta: {
    extractor: null,
    extractorVersion: 0,
    provider: null,
    durationMs: null,
    pageCount: null,
    refiners: [],
    waitingFor: [],
    corrected: false,
    omissions: []
  }
});

test.server.stable(
  'native authored assessments retain exact judgments, reject foreign passages, paginate and become stale independently of evidence availability',
  async ({ rpc, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const evidence = await rpc.call('pages.create', {
      createKey: 'assessment-evidence',
      title: 'Evidence',
      document: body('Evidence 😀'),
      inputs: [],
      citations: []
    });

    assert.ok(evidence.version);
    const exact = evidence.version;
    const input = { kind: 'page' as const, versionId: exact.id };
    const target = { blockId: exact.document.blocks[0]!.id, start: 0, end: 8 };
    const citation = {
      marker: 1,
      input,
      anchor: { type: 'authored' as const },
      target,
      quote: 'Evidence'
    };
    const claim = await rpc.call('pages.create', {
      createKey: 'assessment-claim',
      title: 'Claim',
      document: body('Claim statement'),
      inputs: [input],
      citations: [citation]
    });

    assert.ok(claim.version);
    const version = claim.version;
    const value = {
      claim: {
        pageId: claim.id,
        range: {
          versionId: version.id,
          snapshotId: version.snapshotId,
          blockId: version.document.blocks[0]!.id,
          start: 0,
          end: 5
        }
      },
      evidence: input,
      evidenceRange: target,
      marker: 1,
      judgment: 'contradicts' as const,
      note: 'My explicit reasoning'
    };

    await expect(
      rpc.call('pages.assessCitation', { ...value, evidenceRange: { ...target, end: 7 } })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    const first = await rpc.call('pages.assessCitation', value);
    const second = await rpc.call('pages.assessCitation', {
      ...value,
      judgment: 'uncertain'
    });
    const page = await rpc.call('pages.assessments', { versionId: version.id, limit: 1 });

    assert.strictEqual(page.items[0]!.id, second.id);
    assert.ok(page.items[0]!.state === 'assessed');
    assert.ok(page.items[0]!.assessment.independentVerification === false);
    assert.strictEqual(page.nextCursor, second.id);
    assert.strictEqual(
      (
        await rpc.call('pages.assessments', {
          versionId: version.id,
          limit: 1,
          cursor: second.id
        })
      ).items[0]!.id,
      first.id
    );
    await rpc.call('pages.save', {
      pageId: evidence.id,
      expectedVersionId: exact.id,
      key: 'assessment-edit',
      document: {
        ...exact.document,
        blocks: [
          {
            ...exact.document.blocks[0]!,
            text: 'Evidence amended',
            content: {
              type: 'paragraph',
              inlines: [{ type: 'text', text: 'Evidence amended', marks: [] }]
            }
          }
        ]
      }
    });
    const stale = await rpc.call('pages.assessments', { versionId: version.id, limit: 10 });

    assert.ok(stale.items.every((item) => item.state === 'stale'));
    assert.strictEqual(stale.items[1]!.assessment.note, value.note);
    assert.ok(
      (await rpc.call('pages.version', { id: exact.id })).document.blocks[0]!.text === 'Evidence 😀'
    );
  }
);
