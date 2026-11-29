import { StudyRpc } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Checks the live system RPC surface against a running in-process server and its     │
 * │ published search results.                                                                │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises native System RPC returns published quiz search identities.                  │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { sql } from '@study/db';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { makeStudyClient } from '#server/client/index';
import { serve } from '#server/runtime/index';

test.server.stable(
  'native System RPC returns published quiz search identities',
  async ({ resources: location, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const app = await location.openApp({ path: location.path });
    const server = await serve(app);

    try {
      const db = app.store.db.orm;

      db.run(
        sql`INSERT INTO projects(id,name,created_at,updated_at) VALUES (1,'Science',1,1),(2,'Other',1,1)`
      );
      db.run(
        sql`INSERT INTO materials(id,kind,title,created_at,updated_at) VALUES (1,'quiz','Astronomy',1,1)`
      );
      db.run(
        sql`INSERT INTO material_versions(id,material_id,kind,number,status,created_at) VALUES (1,1,'quiz',1,'draft',1)`
      );
      db.run(sql`INSERT INTO material_quiz_versions(version_id) VALUES (1)`);
      db.run(
        sql`INSERT INTO material_quiz_questions(id,version_id,position,kind,prompt,explanation) VALUES (1,1,0,'open','Solar orbit','Hidden')`
      );
      db.run(
        sql`INSERT INTO material_quiz_open_answers(question_id,reference_answer) VALUES (1,'Private')`
      );
      db.run(sql`UPDATE material_versions SET status='published',published_at=2 WHERE id=1`);
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const client = yield* makeStudyClient(StudyRpc, { baseUrl: server.url });
            const result = yield* client['system.search']({ query: 'solar', limit: 1 });

            expect(result.hits[0]?.target).toStrictEqual({
              type: 'question',
              materialId: 1n,
              versionId: 1n,
              questionId: 1n
            });
            const filtered = yield* client['system.search']({
              query: 'solar',
              limit: 10,
              kinds: ['note', 'message']
            });

            expect(filtered.hits).toStrictEqual([]);
            const material = yield* client['system.search']({
              query: 'astronomy',
              limit: 10,
              kinds: ['material']
            });

            assert.ok(
              material.hits[0]?.target.type === 'material' &&
                material.hits[0].target.materialKind === 'quiz'
            );
            const other = yield* client['system.search']({
              query: 'solar',
              limit: 10,
              project: 2n as never
            });

            assert.strictEqual(other.hits.length, 0);
          })
        )
      );
    } finally {
      await server.close();
      await app.close();
      await location.close();
    }
  }
);

test.server.stable(
  'native System RPC finds a word that occurs only in a notebook body',
  async ({ resources: location, expect }) => {
    const app = await location.openApp({ path: location.path });
    const server = await serve(app);

    try {
      await Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const client = yield* makeStudyClient(StudyRpc, { baseUrl: server.url });
            const search = (query: string, project: typeof created.id) =>
              client['system.search']({ query, limit: 10, project, kinds: ['note', 'message'] });
            const created = yield* client['projects.createProject']({ name: 'Biology' });
            const note = yield* client['notes.createUntitledNote']({
              project: created.id,
              initialMessage: { text: 'Glycolysis happens in the cytoplasm.', notebookBody: true }
            });

            yield* client['notes.renameNote']({ id: note.id, title: 'Cellular respiration' });
            expect(
              (yield* search('cytoplasm', created.id)).hits.map((hit) => hit.target)
            ).toStrictEqual([{ type: 'note', noteId: note.id }]);
            const body = yield* client['notes.body']({ noteId: note.id });

            yield* client['notes.saveBody']({
              noteId: note.id,
              text: 'Pyruvate enters the mitochondria.',
              expectedVersionId: body.versionId
            });
            expect(
              (yield* search('mitochondria', created.id)).hits.map((hit) => hit.target)
            ).toStrictEqual([{ type: 'note', noteId: note.id }]);
            expect((yield* search('cytoplasm', created.id)).hits).toStrictEqual([]);
          })
        )
      );
    } finally {
      await server.close();
      await app.close();
      await location.close();
    }
  }
);
