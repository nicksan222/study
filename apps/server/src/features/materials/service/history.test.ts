import { historyPolicySchema, historyVersionIdsSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises bounded history pruning through migrated SQLite and native RPC.          │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Preserves current publications and exact historical tombstone semantics.               │
 * │ - Covers scope changes, policy bounds, idempotency and bounded candidate batches.        │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Public services and native Workflows retain production ownership and publication guards. │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { MaterialsRpc } from '@study/contracts';
import { sql } from '@study/db';
import * as s from '@study/db';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Materials } from '#server/features/materials/index';
import { MaterialsRpcLive } from '#server/features/materials/rpc/index';
import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';
import { testLiveQueries } from '#testing/live-queries';
import { deletionDocument, acceptMaterialDeletion } from '#testing/material-deletion';
import { cleanupHistory as cleanup } from '#testing/material-history';
import { cleanup as cleanupNote } from '#testing/note-deletion';
import { pageTransformFixture } from '#testing/page-transform';
import { withTestPublication } from '#testing/publication';

const cards = (front: string) => ({
  kind: 'flashcards' as const,
  cards: [{ front, back: 'Answer' }]
});

/** A fixture closed when the test finishes, with its promise-returning materials service. */
async function open({
  databases,
  onTestFinished
}: Pick<test.server.Context, 'databases' | 'onTestFinished'>) {
  const f = await pageTransformFixture(databases);

  onTestFinished(() => f.close());

  return { f, m: await f.use(Materials) };
}

test.server.stable(
  'retention policy and explicit candidate scope have positive finite bounds',
  ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const policy = Schema.decodeUnknownSync(historyPolicySchema);

    expect(policy({ keepLatest: 1 })).toStrictEqual({ keepLatest: 1 });

    expect(policy({ keepLatest: 1000 })).toStrictEqual({ keepLatest: 1000 });

    for (const keepLatest of [0, -1, 1001, 1.5]) assert.throws(() => policy({ keepLatest }));

    const ids = Schema.decodeUnknownSync(historyVersionIdsSchema);

    assert.throws(() => ids([1n, 1n]));

    assert.throws(() => ids(Array.from({ length: 101 }, (_, i) => BigInt(i + 1))));
  }
);

test.server.stable(
  'native RPC prunes exact learning history while preserving its current version and an independent output',
  async ({ databases, onTestFinished, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { f, m } = await open({ databases, onTestFinished });
    const root = await m.create({
      title: 'History',
      content: cards('flowchart TD\nA[HISTORY_MARKER_REMOVE]'),
      publish: true
    });

    await m.createVersion({
      materialId: root.id,
      content: cards('flowchart TD\nA[CURRENT_MARKER_KEEP]'),
      publish: true
    });
    const derivative = await m.create({
      title: 'Copy',
      content: cards('flowchart TD\nA[COPY_MARKER_KEEP]'),
      publish: true
    });
    const current = await m.material({ id: root.id });
    const input = await f.run(
      Effect.gen(function* () {
        const client = yield* RpcTest.makeClient(MaterialsRpc, { flatten: true }).pipe(
          Effect.provide(MaterialsRpcLive.pipe(Layer.provide(testLiveQueries)))
        );
        const scope = { materialId: root.id, policy: { keepLatest: 1 } };
        const preview = yield* client('materials.previewHistoryPrune', scope);

        expect(preview.candidateIds).toStrictEqual([root.version.id]);
        expect(preview.references).toStrictEqual([]);
        assert.ok(preview.removedBodyBytes > 0n);
        const input = {
          ...scope,
          operationId: 'history-rpc',
          candidateIds: preview.candidateIds,
          token: preview.token
        };
        const accepted = yield* client('materials.requestHistoryPrune', input);

        assert.ok(accepted.status === 'pending');
        expect(yield* client('materials.requestHistoryPrune', input)).toStrictEqual(accepted);

        return input;
      })
    );

    await expect(m.materialVersion({ id: root.version.id })).rejects.toMatchObject({
      kind: 'not_found'
    });
    await cleanup(f, input.operationId, assert);
    assert.ok((await m.historyPrune({ operationId: input.operationId })).status === 'completed');
    expect(await m.material({ id: root.id })).toStrictEqual(current);
    assert.strictEqual(
      (await m.materialVersion({ id: derivative.version.id })).id,
      derivative.version.id
    );
    expect((await m.materialVersion({ id: derivative.version.id })).inputs).toStrictEqual([]);
    const history = await m.materialVersions({ materialId: root.id, limit: 30 });

    assert.ok(history.items.find((v) => v.id === root.version.id)?.availability === 'unavailable');
    assert.strictEqual(
      (await m.materialVersions({ materialId: root.id, cursor: root.version.id, limit: 30 })).items
        .length,
      0
    );
    expect(await m.requestHistoryPrune(input)).toStrictEqual(
      await m.historyPrune({ operationId: input.operationId })
    );
    expect(
      f.context.db.orm.all(
        sql`SELECT front AS payload FROM material_flashcard_entries WHERE front LIKE '%HISTORY_MARKER_REMOVE%'`
      )
    ).toStrictEqual([]);
    assert.strictEqual(f.context.db.orm.select().from(s.material_deletion_members).all().length, 0);
    expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable(
  'preview invalidates on new content, scope cannot expand, drafts are protected and no-op is explicit',
  async ({ databases, onTestFinished, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { f, m } = await open({ databases, onTestFinished });
    const invalid = { kind: 'invalid_input' };
    const root = await m.create({
      title: 'Bounds',
      content: cards('flowchart TD\nA[old]'),
      publish: true
    });
    const scope = { materialId: root.id, policy: { keepLatest: 1 } };
    const first = await m.previewHistoryPrune(scope);

    expect(first.candidateIds).toStrictEqual([]);
    const draft = await m.createVersion({
      materialId: root.id,
      content: cards('flowchart TD\nA[draft]'),
      publish: false
    });
    const latest = await m.createVersion({
      materialId: root.id,
      content: cards('flowchart TD\nA[new]'),
      publish: true
    });

    await expect(
      m.requestHistoryPrune({
        ...scope,
        operationId: 'stale',
        candidateIds: [],
        token: first.token
      })
    ).rejects.toMatchObject(invalid);
    const preview = await m.previewHistoryPrune(scope);

    assert.ok(draft.status === 'draft');
    assert.ok(!preview.candidateIds.includes(draft.id));
    assert.ok(preview.protected.some((p) => p.versionId === draft.id && p.reason === 'draft'));
    assert.ok(
      preview.protected.some((p) => p.versionId === latest.id && p.reason === 'keep_latest')
    );
    await expect(
      m.requestHistoryPrune({
        ...scope,
        operationId: 'expanded',
        candidateIds: [root.version.id, latest.id],
        token: preview.token
      })
    ).rejects.toMatchObject(invalid);
    const noopScope = { materialId: root.id, policy: { keepLatest: 1000 } };
    const noop = await m.previewHistoryPrune(noopScope);

    expect(noop.candidateIds).toStrictEqual([]);
    const input = await m.requestHistoryPrune({
      ...noopScope,
      operationId: 'noop',
      candidateIds: [],
      token: noop.token
    });

    await cleanup(f, input.operationId, assert);
    assert.ok((await m.historyPrune({ operationId: input.operationId })).status === 'completed');
  }
);

test.server.stable(
  'cleanup failure remains visible, retry advances exactly once and stale settlement cannot complete a newer attempt',
  async ({ databases, onTestFinished, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { f, m } = await open({ databases, onTestFinished });
    const root = await m.create({
      title: 'Retry',
      content: cards('flowchart TD\nA[retry-old]'),
      publish: true
    });

    await m.createVersion({
      materialId: root.id,
      content: cards('flowchart TD\nA[retry-current]'),
      publish: true
    });
    const scope = { materialId: root.id, policy: { keepLatest: 1 } };
    const preview = await m.previewHistoryPrune(scope);
    const { operationId } = await m.requestHistoryPrune({
      ...scope,
      operationId: 'retry-history',
      candidateIds: preview.candidateIds,
      token: preview.token
    });
    const staleFailure = { operationId, attempt: 1, errorKind: 'internal' } as const;

    await m.failMaterialHistory(staleFailure);
    assert.strictEqual((await m.retryHistoryPrune({ operationId })).attempt, 2);
    assert.ok((await m.failMaterialHistory(staleFailure)).status === 'pending');
    const failure = await f.run(
      withTestPublication(
        f.context,
        Effect.gen(function* () {
          const settled = yield* (yield* Materials).finishMaterialHistory({
            operationId,
            attempt: 1
          });

          assert.ok(settled.status === 'pending');
        }).pipe(Effect.provide(f.domain()))
      )
    );

    assert.strictEqual(failure, undefined);
    await expect(acceptMaterialDeletion(f, root.id)).rejects.toSatisfy(() => true);
    await cleanup(f, operationId, assert);
    await acceptMaterialDeletion(f, root.id);
  }
);

test.server.stable(
  'authored exact captures block body retirement until raw note cleanup, while fresh work uses the independent current head',
  async ({ databases, onTestFinished, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { f } = await open({ databases, onTestFinished });
    const docs = await f.use(Pages);
    const chats = await f.use(Notes);
    const root = await docs.create({
      createKey: 'capture-prune',
      title: 'Input history',
      document: deletionDocument('CAPTURE_PAYLOAD_PRUNE'),
      inputs: [],
      citations: []
    });

    assert.ok(root.version);
    const note = await chats.createUntitledNote({});

    await docs.attach({ noteId: note.id, pageId: root.id });
    await chats.postMessage({ noteId: note.id, text: 'RAW_MESSAGE_PRIVATE', requestReply: false });
    await chats.updateNoteSelection({
      noteId: note.id,
      expectedRevision: 0n,
      targets: [
        { input: { kind: 'page', versionId: root.version.id }, scope: { kind: 'document' } }
      ]
    });
    const capture = await chats.captureNoteContext({
      noteId: note.id,
      intentKey: 'same-run',
      instruction: 'PRIVATE_CAPTURE_PRUNE',
      preferences: {}
    });
    const generation = await chats.requestPageTransform({
      contextRequestId: capture.requestId,
      title: 'Pending',
      operations: ['clarity']
    });
    const current = await docs.save({
      pageId: root.id,
      expectedVersionId: root.version.id,
      key: 'current-head',
      document: deletionDocument('FRESH_INPUT_KEEP')
    });
    const scope = { pageId: root.id, keepLatest: 1 };
    const preview = await docs.previewHistory(scope);

    expect(preview.blockedVersionIds).toStrictEqual([root.version.id]);
    await expect(docs.retireHistory({ ...scope, token: preview.token })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    assert.ok(
      (await chats.noteContext({ requestId: capture.requestId })).instruction ===
        'PRIVATE_CAPTURE_PRUNE'
    );
    await chats.deleteNote(note.id);
    const released = await docs.previewHistory(scope);

    expect(released.blockedVersionIds).toStrictEqual([]);
    await docs.retireHistory({ ...scope, token: released.token });
    await cleanupNote(f, note.id, assert);
    await f.reopen();
    const reopenedDocs = await f.use(Pages);
    const reopenedChats = await f.use(Notes);
    const currentId = current.submittedVersionId;

    await expect(reopenedChats.noteContext({ requestId: capture.requestId })).rejects.toMatchObject(
      { kind: 'not_found' }
    );
    assert.ok((await reopenedDocs.transform({ requestId: generation.id })).cancelled === true);
    await expect(
      reopenedChats.retryPageTransform({ requestId: generation.id, retryId: 'no-resurrection' })
    ).rejects.toMatchObject({ kind: 'not_found' });
    const fresh = await reopenedChats.createUntitledNote({});

    await reopenedDocs.attach({ noteId: fresh.id, pageId: root.id });
    await reopenedChats.updateNoteSelection({
      noteId: fresh.id,
      expectedRevision: 0n,
      targets: [{ input: { kind: 'page', versionId: currentId }, scope: { kind: 'document' } }]
    });
    const captured = await reopenedChats.captureNoteContext({
      noteId: fresh.id,
      intentKey: 'fresh',
      instruction: '',
      preferences: {}
    });

    expect(captured.inputs[0]?.input).toStrictEqual({ kind: 'page', versionId: currentId });
    assert.strictEqual((await reopenedDocs.page({ id: root.id })).headVersionId, currentId);
    assert.strictEqual(
      f.context.db.orm.get(
        sql`SELECT count(*) n FROM message_versions WHERE text='RAW_MESSAGE_PRIVATE'`
      )?.n,
      0n
    );
    expect(f.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable(
  'history candidate batches are deterministic oldest-first and bounded to one hundred identities',
  async ({ databases, onTestFinished, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { f, m } = await open({ databases, onTestFinished });
    const root = await m.create({ title: 'Batch', content: cards('graph TD; A'), publish: true });
    const ids = [root.version.id];

    for (let number = 2; number <= 103; number++)
      ids.push(
        (
          await m.createVersion({
            materialId: root.id,
            content: cards(`graph TD; V${number}`),
            publish: true
          })
        ).id
      );

    const scope = { materialId: root.id, policy: { keepLatest: 1 } };
    const preview = await m.previewHistoryPrune(scope);

    expect(preview.candidateIds).toStrictEqual(ids.slice(0, 100));
    assert.ok(preview.hasMore === true);
    assert.strictEqual((await m.previewHistoryPrune(scope)).token, preview.token);
    await m.requestHistoryPrune({
      ...scope,
      operationId: 'bounded-batch',
      candidateIds: preview.candidateIds,
      token: preview.token
    });
    await cleanup(f, 'bounded-batch', assert);
    const next = await m.previewHistoryPrune(scope);

    expect(next.candidateIds).toStrictEqual(ids.slice(100, 102));
    assert.ok(next.hasMore === false);
    assert.strictEqual((await m.material({ id: root.id })).version.id, ids[102]);
  }
);
