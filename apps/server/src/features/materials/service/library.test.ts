import { projectIdSchema, materialIdSchema, noteIdSchema } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies library identities survive collection and note organization changes.      │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises real native RPC and service membership mutations.                            │
 * │ - Checks captured generation scope and durable SQLite retention.                         │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses migrated temporary databases and public feature services without provider access.   │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { MaterialsRpc } from '@study/contracts';
import type { MaterialContentInput } from '@study/contracts';
import { NotesRpc } from '@study/contracts';
import { plainBlock } from '@study/contracts';
import { sql } from '@study/db';
import { workflowEvents } from '@study/db';
import type { Promisified } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';
import { RpcTest } from 'effect/rpc';

import { Materials } from '#server/features/materials/index';
import { NotesRpcLive } from '#server/features/notes/rpc/index';
import { Notes } from '#server/features/notes/service/index';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';
import { testLiveQueries } from '#testing/live-queries';
import { materialRpcHandlers } from '#testing/material-rpc';

const content = {
  kind: 'flashcards',
  cards: [{ front: 'flowchart TD\nA-->B', back: 'Answer' }]
} satisfies MaterialContentInput;

const authored = () => ({
  blocks: [plainBlock('paragraph', 'Independent library', { type: 'authored' })],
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
});

async function createAuthored(
  assert: test.Assert,
  docs: Promisified<(typeof Pages)['Service']>,
  projectId: typeof projectIdSchema.Type,
  title: string
) {
  const page = await docs.create({
    createKey: crypto.randomUUID(),
    projectId,
    title,
    document: authored(),
    inputs: [],
    citations: []
  });

  assert.ok(page.version);

  return { ...page, version: page.version };
}

const listAll = { archived: false, limit: 10 } as const;

test.server.stable(
  'native RPC creates an uncollected material shared by quick notes and preserves it after note deletion',
  async ({ feature, expect }) => {
    const host = await feature(
      Layer.mergeAll(materialRpcHandlers, NotesRpcLive.pipe(Layer.provide(testLiveQueries))).pipe(
        Layer.provide(Layer.mergeAll(Materials.layer, Notes.layer, Settings.layer))
      )
    );
    const clients = Effect.all([
      RpcTest.makeClient(MaterialsRpc, { flatten: true }),
      RpcTest.makeClient(NotesRpc, { flatten: true })
    ]);
    const saved = await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const [materials, notes] = yield* clients;
          const material = yield* materials('materials.create', { title: 'Library', content });
          const first = yield* notes('notes.createNote', { title: 'First' });
          const second = yield* notes('notes.createNote', { title: 'Second' });

          for (const note of [first, second])
            yield* materials('materials.attach', { noteId: note.id, materialId: material.id });

          yield* materials('materials.detach', { noteId: first.id, materialId: material.id });
          expect(
            (yield* materials('materials.materials', { noteId: second.id, ...listAll })).items[0]
              ?.id
          ).toBe(material.id);
          expect(
            (yield* materials('materials.materials', { noteId: first.id, ...listAll })).items
          ).toHaveLength(0);
          yield* notes('notes.deleteNote', { id: second.id });

          return material;
        })
      )
    );

    await host.reopen();
    await host.run(
      Effect.scoped(
        Effect.gen(function* () {
          const [materials] = yield* clients;
          const reopened = yield* materials('materials.material', { id: saved.id });

          expect(reopened.version.id).toBe(saved.version.id);
          expect(reopened.version.content).toStrictEqual(saved.version.content);
          expect((yield* materials('materials.materials', listAll)).items[0]?.id).toBe(saved.id);
        })
      )
    );
  }
);

test.server.stable(
  'flat collections organize shared materials and notes without owning source bytes or lineage',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(
      Layer.mergeAll(Projects.layer, Materials.layer, Pages.layer, Sources.layer, Notes.layer)
    );
    const { orm } = host.context.db;
    const projects = await host.use(Projects);
    const materials = await host.use(Materials);
    const a = await projects.createProject({ name: 'A' });
    const b = await projects.createProject({ name: 'B' });
    const note = await (await host.use(Notes)).createNote({ title: 'Quick' });
    const source = await (
      await host.use(Sources)
    ).createSource({
      name: 'original.txt',
      projectId: a.id,
      bytes: new TextEncoder().encode('Original bytes')
    });
    const original = await materials.create({
      projectId: a.id,
      title: 'Independent learning diagram',
      content
    });
    const evidence = await createAuthored(
      assert,
      await host.use(Pages),
      a.id,
      'Exact authored input'
    );
    const material = await materials.create({
      title: 'Shared',
      content,
      inputs: [{ kind: 'page', versionId: evidence.version.id }]
    });
    const ids = async (projectId: typeof projectIdSchema.Type) =>
      (await materials.materials({ projectId, ...listAll })).items.map((m) => m.id);

    for (const project of [a, b]) {
      await projects.addMaterial({ projectId: project.id, materialId: material.id });
      await projects.addNote({ projectId: project.id, noteId: note.id });
    }

    await projects.addMaterial({ projectId: a.id, materialId: original.id });
    await projects.addMaterial({ projectId: a.id, materialId: material.id });
    expect(await ids(a.id)).toHaveLength(2);
    await projects.removeMaterial({ projectId: a.id, materialId: material.id });
    expect(await ids(a.id)).toStrictEqual([original.id]);
    expect(await ids(b.id)).toStrictEqual([material.id]);
    const outboxBefore = orm.select().from(workflowEvents).all().length;
    const missingProject = Schema.decodeUnknownSync(projectIdSchema)(999n);
    const missingMaterial = Schema.decodeUnknownSync(materialIdSchema)(999n);
    const missingNote = Schema.decodeUnknownSync(noteIdSchema)(999n);

    for (const mutation of [
      () => projects.addMaterial({ projectId: missingProject, materialId: material.id }),
      () => projects.addMaterial({ projectId: a.id, materialId: missingMaterial }),
      () => projects.addNote({ projectId: a.id, noteId: missingNote }),
      () =>
        materials.create({ title: 'Rolled back', projectId: a.id, noteId: missingNote, content })
    ])
      await expect(mutation()).rejects.toMatchObject({ kind: 'not_found' });

    expect(orm.select().from(workflowEvents).all()).toHaveLength(outboxBefore);
    expect((await materials.materials(listAll)).items).toHaveLength(2);
    await projects.deleteProject({ id: a.id });
    await host.reopen();
    const reopened = await (await host.use(Materials)).material({ id: material.id });

    expect(reopened.version.id).toBe(material.version.id);
    expect(reopened.version.inputs).toStrictEqual([
      { kind: 'page', versionId: evidence.version.id }
    ]);
    expect(reopened.projectIds).toStrictEqual([b.id]);
    expect((await (await host.use(Notes)).note(note.id)).projectIds).toStrictEqual([b.id]);
    const sources = await host.use(Sources);

    expect((await sources.source(source.id)).id).toBe(source.id);
    expect(
      new TextDecoder().decode(
        (await sources.exportRevision({ sourceId: source.id, revision: 1n })).bytes
      )
    ).toBe('Original bytes');
    expect(host.context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);

test.server.stable(
  'generation scope stays exact across shared membership removal, reopen and last collection deletion',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const host = await feature(
      Layer.mergeAll(Projects.layer, Materials.layer, Pages.layer, Notes.layer)
    );
    const open = async () => ({
      orm: host.context.db.orm,
      projects: await host.use(Projects),
      materials: await host.use(Materials),
      docs: await host.use(Pages),
      notes: await host.use(Notes)
    });
    const invalid = { kind: 'invalid_input' };
    let { orm, projects, materials, docs, notes } = await open();
    const a = await projects.createProject({ name: 'Requested' });
    const b = await projects.createProject({ name: 'Other membership' });
    const input = await createAuthored(assert, docs, a.id, 'Captured');
    const unrelated = await createAuthored(assert, docs, a.id, 'Unselected');
    const note = await notes.createNote({ title: 'Selection is not scope' });
    const inputs = [{ kind: 'page' as const, versionId: input.version.id }];
    const noteMaterials = async () =>
      (await docs.pages({ noteId: note.id, ...listAll })).items.length;

    await docs.attachProject({ projectId: b.id, pageId: input.id });
    await projects.addNote({ projectId: a.id, noteId: note.id });

    for (const page of [input, unrelated]) await docs.attach({ noteId: note.id, pageId: page.id });

    const request = await materials.requestMaterialGeneration({
      projectId: a.id,
      title: 'Exact',
      kind: 'flashcards',
      inputs
    });

    await docs.save({
      pageId: input.id,
      expectedVersionId: input.version.id,
      key: 'advance-head',
      document: authored()
    });
    await docs.detachProject({ projectId: a.id, pageId: input.id });
    const events = orm.select().from(workflowEvents).all();
    const requests = orm.all(sql`SELECT * FROM material_generation_requests`);

    await expect(materials.materialGeneration({ requestId: request.id })).rejects.toMatchObject(
      invalid
    );
    await expect(
      materials.requestMaterialGeneration({
        projectId: a.id,
        title: 'No fallback',
        kind: 'flashcards',
        inputs
      })
    ).rejects.toMatchObject(invalid);
    expect(orm.select().from(workflowEvents).all()).toStrictEqual(events);
    expect(orm.all(sql`SELECT * FROM material_generation_requests`)).toStrictEqual(requests);

    await host.reopen();
    ({ orm, projects, materials, docs, notes } = await open());
    await expect(materials.materialGeneration({ requestId: request.id })).rejects.toMatchObject(
      invalid
    );
    await docs.attachProject({ projectId: a.id, pageId: input.id });
    expect((await materials.materialGeneration({ requestId: request.id })).inputs).toStrictEqual(
      inputs
    );
    await projects.removeNote({ projectId: a.id, noteId: note.id });
    expect((await notes.note(note.id)).projectIds).toStrictEqual([]);
    expect(await noteMaterials()).toBe(2);
    await projects.deleteProject({ id: a.id });
    await projects.deleteProject({ id: b.id });
    await expect(materials.materialGeneration({ requestId: request.id })).rejects.toMatchObject({
      kind: 'not_found'
    });

    await host.reopen();
    ({ orm, docs, notes } = await open());

    for (const page of [input, unrelated]) {
      expect((await docs.page({ id: page.id })).projectIds).toStrictEqual([]);
      expect((await docs.version({ id: page.version.id })).document).toStrictEqual(
        page.version.document
      );
    }

    expect((await notes.note(note.id)).projectIds).toStrictEqual([]);
    expect(await noteMaterials()).toBe(2);
    expect(orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
  }
);
