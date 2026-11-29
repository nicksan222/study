import { materialIdSchema, noteIdSchema, projectIdSchema } from '@study/contracts';
import type { MaterialContentInput } from '@study/contracts';
import { sql, workflowEvents } from '@study/db';
import { Database, ServerContext } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';

import { Materials } from '#server/features/materials/index';
import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { Sources } from '#server/features/sources/index';
import { deletionDocument } from '#testing/material-deletion';

const content = {
  kind: 'flashcards',
  cards: [{ front: 'flowchart TD\nA-->B', back: 'Answer' }]
} satisfies MaterialContentInput;

test.server.stable(
  'flat collections organize shared materials and notes without owning source bytes or lineage',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    let context = new ServerContext(await location.open());
    const services = () =>
      Layer.mergeAll(Projects.layer, Materials.layer, Pages.layer, Sources.layer, Notes.layer).pipe(
        Layer.provideMerge(Layer.succeed(Database, { store: context }))
      );

    try {
      const saved = await Effect.runPromise(
        Effect.gen(function* () {
          const projects = yield* Projects,
            materials = yield* Materials,
            sources = yield* Sources,
            notes = yield* Notes;
          const a = yield* projects.createProject({ name: 'A' }),
            b = yield* projects.createProject({ name: 'B' });
          const note = yield* notes.createNote({ title: 'Quick' });
          const source = yield* sources.createSource({
            name: 'original.txt',
            projectId: a.id,
            bytes: new TextEncoder().encode('Original bytes')
          });
          const original = yield* materials.create({
            projectId: a.id,
            title: 'Independent learning diagram',
            content
          });
          const pages = yield* Pages;
          const evidence = yield* pages.create({
            createKey: crypto.randomUUID(),
            projectId: a.id,
            title: 'Exact authored input',
            document: deletionDocument('Independent library'),
            inputs: [],
            citations: []
          });

          assert.ok(evidence.version);
          const material = yield* materials.create({
            title: 'Shared',
            content,
            inputs: [{ kind: 'page', versionId: evidence.version.id }]
          });

          for (const project of [a, b]) {
            yield* projects.addMaterial({ projectId: project.id, materialId: material.id });
            yield* projects.addNote({ projectId: project.id, noteId: note.id });
          }

          yield* projects.addMaterial({ projectId: a.id, materialId: original.id });
          yield* projects.addMaterial({ projectId: a.id, materialId: material.id });
          assert.strictEqual(
            (yield* materials.materials({ projectId: a.id, archived: false, limit: 10 })).items
              .length,
            2
          );
          yield* projects.removeMaterial({ projectId: a.id, materialId: material.id });
          expect(
            (yield* materials.materials({
              projectId: a.id,
              archived: false,
              limit: 10
            })).items.map((m) => m.id)
          ).toStrictEqual([original.id]);
          expect(
            (yield* materials.materials({
              projectId: b.id,
              archived: false,
              limit: 10
            })).items.map((m) => m.id)
          ).toStrictEqual([material.id]);
          const outboxBefore = context.db.orm.select().from(workflowEvents).all().length;
          const missingProject = Schema.decodeUnknownSync(projectIdSchema)(999n);
          const missingMaterial = Schema.decodeUnknownSync(materialIdSchema)(999n);
          const missingNote = Schema.decodeUnknownSync(noteIdSchema)(999n);

          for (const mutation of [
            projects.addMaterial({ projectId: missingProject, materialId: material.id }),
            projects.addMaterial({ projectId: a.id, materialId: missingMaterial }),
            projects.addNote({ projectId: a.id, noteId: missingNote }),
            materials.create({
              title: 'Rolled back',
              projectId: a.id,
              noteId: missingNote,
              content
            })
          ])
            assert.ok((yield* Effect.flip(mutation)).kind === 'not_found');

          assert.strictEqual(
            context.db.orm.select().from(workflowEvents).all().length,
            outboxBefore
          );
          assert.strictEqual(
            (yield* materials.materials({ archived: false, limit: 10 })).items.length,
            2
          );
          yield* projects.deleteProject({ id: a.id });

          return { material, evidenceVersionId: evidence.version.id, source, note, b };
        }).pipe(Effect.provide(services()))
      );

      context.close();
      context = new ServerContext(await location.open());
      await Effect.runPromise(
        Effect.gen(function* () {
          const materials = yield* Materials,
            notes = yield* Notes,
            sources = yield* Sources;
          const material = yield* materials.material({ id: saved.material.id });

          assert.strictEqual(material.version.id, saved.material.version.id);
          expect(material.version.inputs).toStrictEqual([
            { kind: 'page', versionId: saved.evidenceVersionId }
          ]);
          expect(material.projectIds).toStrictEqual([saved.b.id]);
          expect((yield* notes.note(saved.note.id)).projectIds).toStrictEqual([saved.b.id]);
          assert.strictEqual((yield* sources.source(saved.source.id)).id, saved.source.id);
          assert.ok(
            new TextDecoder().decode(
              (yield* sources.exportRevision({ sourceId: saved.source.id, revision: 1n })).bytes
            ) === 'Original bytes'
          );
          expect(context.db.orm.all(sql`PRAGMA foreign_key_check`)).toStrictEqual([]);
        }).pipe(Effect.provide(services()))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
