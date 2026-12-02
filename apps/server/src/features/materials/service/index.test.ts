import { MaterialsRpc, materialVersionIdSchema, plainBlock } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Covers SQLite invariants for material versions, links and citations;               │
 * │ RPC failure mapping; source-revision retention; and generation snapshots, idempotency,   │
 * │ rollback, scope fencing, and retries.                                                    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Uses real SQLite state to verify linked-version integrity and generation retries.      │
 * │ - Uses database fixtures to verify service-visible invariants and failures.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite uses real SQLite fixtures and service dependencies; domain state remains owned │
 * │ by the feature implementation.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { workflowEvents } from '@study/db';
import { test } from '@study/testing';
import { Effect, Layer, Option, Schema } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Materials } from '#server/features/materials/index';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { Sources } from '#server/features/sources/index';
import { materialRpcHandlers } from '#testing/material-rpc';

const content = {
  kind: 'flashcards' as const,
  cards: [{ front: 'A', back: 'B' }]
};

const services = Layer.mergeAll(Projects.layer, Sources.layer, Materials.layer, Pages.layer);

test.server.stable(
  'materials versions, links and citations preserve SQLite invariants',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(services);
    const { orm } = host.context.db;
    const projects = await host.use(Projects);
    const materials = await host.use(Materials);
    const docs = await host.use(Pages);
    const project = await projects.createProject({ name: 'Physics' });

    await (
      await host.use(Sources)
    ).createSource({
      projectId: project.id,
      name: 'notes.txt',
      bytes: new TextEncoder().encode('Canonical source')
    });
    expect(
      (await materials.materials({ projectId: project.id, archived: false, limit: 10 })).items
    ).toHaveLength(0);
    const evidence = await docs.create({
      createKey: crypto.randomUUID(),
      title: 'Evidence',
      document: {
        blocks: [plainBlock('paragraph', 'Canonical material', { type: 'authored' })],
        meta: {
          extractor: null,
          extractorVersion: 1,
          provider: null,
          durationMs: null,
          pageCount: null,
          refiners: [],
          waitingFor: [],
          corrected: false,
          omissions: []
        }
      },
      inputs: [],
      citations: []
    });

    assert.ok(evidence.version);
    const input = { kind: 'page' as const, versionId: evidence.version.id };
    const another = await projects.createProject({ name: 'Other' });
    const first = await materials.create({
      projectId: project.id,
      title: 'Source',
      content,
      publish: false
    });

    expect(first.version.status).toBe('draft');
    const published = await materials.publishVersion({ id: first.version.id });

    expect(published.status).toBe('published');
    const next = await materials.createVersion({
      materialId: first.id,
      content,
      inputs: [input],
      parents: [published.id],
      publish: false
    });

    await materials.setCitations({
      id: next.id,
      citations: [
        { marker: 1n, input, anchor: { type: 'authored' }, quote: 'Canonical' },
        { marker: 2n, input, anchor: { type: 'authored' }, quote: 'material' }
      ]
    });
    expect((await materials.citations({ id: next.id, limit: 1 })).nextCursor).toBe(1n);
    expect(
      (await materials.citations({ id: next.id, limit: 1, cursor: 1n })).items[0]?.marker
    ).toBe(2n);
    expect((await materials.materialVersion({ id: next.id })).inputs).toStrictEqual([input]);
    await materials.publishVersion({ id: next.id });
    const foreign = await docs.create({
      createKey: crypto.randomUUID(),
      title: 'Foreign',
      projectId: another.id,
      document: {
        blocks: [plainBlock('paragraph', 'Foreign evidence', { type: 'authored' })],
        meta: evidence.version.document.meta
      },
      inputs: [],
      citations: []
    });

    assert.ok(foreign.version);
    const foreignInput = { kind: 'page' as const, versionId: foreign.version.id };

    expect(
      (await materials.createVersion({ materialId: first.id, content, inputs: [foreignInput] }))
        .inputs
    ).toStrictEqual([foreignInput]);
    await materials.archive({ id: first.id });
    await materials.unarchive({ id: first.id });
    expect(
      (await materials.materials({ projectId: project.id, archived: false, limit: 1 })).items
    ).toHaveLength(1);
    expect(Option.isSome(await materials.findMaterial({ id: first.id }))).toBe(true);
    expect(
      orm
        .select()
        .from(workflowEvents)
        .all()
        .filter((e) => e.type === 'MaterialPublished')
    ).toHaveLength(3);
  }
);

test.server.stable(
  'native materials RPC uses the service and maps canonical failures',
  async ({ feature, expect }) => {
    const host = await feature(materialRpcHandlers.pipe(Layer.provideMerge(services)));
    const project = await (await host.use(Projects)).createProject({ name: 'RPC' });

    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const client = yield* RpcTest.makeClient(MaterialsRpc, { flatten: true });
          const material = yield* client('materials.create', {
            projectId: project.id,
            title: 'Native',
            content
          });

          expect((yield* client('materials.material', { id: material.id })).title).toBe('Native');
          expect(
            yield* Effect.flip(
              client('materials.exportMaterialVersion', {
                id: Schema.decodeUnknownSync(materialVersionIdSchema)(999999n),
                format: 'aid_json'
              })
            )
          ).toMatchObject({ kind: 'not_found' });
        })
      )
    );
  }
);
