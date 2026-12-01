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

test.server.stable(
  'native System RPC returns published quiz search identities',
  async ({ rpc, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const db = rpc.app.store.db.orm;
    const search = (input: Parameters<(typeof rpc.client)['system.search']>[0]) =>
      rpc.runPromise(rpc.client['system.search'](input));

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

    expect((await search({ query: 'solar', limit: 1 })).hits[0]?.target).toStrictEqual({
      type: 'question',
      materialId: 1n,
      versionId: 1n,
      questionId: 1n
    });
    expect(
      (await search({ query: 'solar', limit: 10, kinds: ['note', 'message'] })).hits
    ).toStrictEqual([]);
    const material = await search({ query: 'astronomy', limit: 10, kinds: ['material'] });

    assert.ok(
      material.hits[0]?.target.type === 'material' &&
        material.hits[0].target.materialKind === 'quiz'
    );
    assert.strictEqual(
      (await search({ query: 'solar', limit: 10, project: 2n as never })).hits.length,
      0
    );
  }
);

test.server.stable(
  'native System RPC finds a word that occurs only in a notebook body',
  async ({ rpc, expect }) => {
    const { client } = rpc;
    const created = await rpc.runPromise(client['projects.createProject']({ name: 'Biology' }));
    const search = async (query: string) =>
      (
        await rpc.runPromise(
          client['system.search']({
            query,
            limit: 10,
            project: created.id,
            kinds: ['note', 'message']
          })
        )
      ).hits.map((hit) => hit.target);
    const note = await rpc.runPromise(
      client['notes.createUntitledNote']({
        project: created.id,
        initialMessage: { text: 'Glycolysis happens in the cytoplasm.', notebookBody: true }
      })
    );

    await rpc.runPromise(
      client['notes.renameNote']({ id: note.id, title: 'Cellular respiration' })
    );
    expect(await search('cytoplasm')).toStrictEqual([{ type: 'note', noteId: note.id }]);
    const body = await rpc.runPromise(client['notes.body']({ noteId: note.id }));

    await rpc.runPromise(
      client['notes.saveBody']({
        noteId: note.id,
        text: 'Pyruvate enters the mitochondria.',
        expectedVersionId: body.versionId
      })
    );
    expect(await search('mitochondria')).toStrictEqual([{ type: 'note', noteId: note.id }]);
    expect(await search('cytoplasm')).toStrictEqual([]);
  }
);
