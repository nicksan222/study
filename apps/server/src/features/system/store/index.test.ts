import { sql } from '@study/db';
import { ServerContext, Database, useStore } from '@study/server';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies search result projection, filtering, limits, and anchored passage         │
 * │ behavior against SQLite fixtures.                                                        │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises search reads bounded project and source projections from SQLite.             │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Pages } from '#server/features/pages/index';
import { deletionDocument } from '#testing/material-deletion';

import { SystemStore } from './index.ts';

test.server.stable(
  'search reads bounded project and source projections from SQLite',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      context.db.orm.run(
        sql`INSERT INTO projects (id,name,created_at,updated_at) VALUES (1,'Physics',1,2)`
      );
      context.db.orm.run(
        sql`INSERT INTO sources (id,project_id,origin,kind,mime,name,size_bytes,sha256,created_at) VALUES (1,1,'attachment','text','text/plain','Physics notes',1,zeroblob(32),3)`
      );
      const store = Effect.runSync(
        useStore(SystemStore).pipe(Effect.provideService(Database, { store: context }))
      );
      const result = await Effect.runPromise(store.searches({ query: 'physics', limit: 10 }));

      expect(result.map((hit) => hit.kind).sort()).toStrictEqual(['project', 'source']);
      expect(
        (
          await Effect.runPromise(
            store.searches({ query: 'physics', limit: 10, kinds: ['source'] })
          )
        ).map((hit) => hit.kind)
      ).toStrictEqual(['source']);
      assert.strictEqual(
        (await Effect.runPromise(store.searches({ query: '!!!', limit: 10 }))).length,
        0
      );
      assert.strictEqual(
        (await Effect.runPromise(store.searches({ query: 'physics', limit: 1 }))).length,
        1
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'a note whose body and sections both match is one search result',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      context.db.orm.run(
        sql`INSERT INTO notes (id,title,title_source,mode,created_at,updated_at) VALUES (1,'Cellular respiration','user','notebook',1,1)`
      );

      for (const [id, text] of [
        [1, 'Glycolysis splits glucose into two pyruvate.'],
        [2, 'Each pyruvate enters the mitochondrion.']
      ] as const) {
        context.db.orm.run(
          sql`INSERT INTO messages (id,note_id,role,created_at) VALUES (${id},1,'user',${id})`
        );
        context.db.orm.run(
          sql`INSERT INTO message_versions (id,message_id,number,origin,status,text,created_at) VALUES (${id},${id},1,'typed','complete',${text},${id})`
        );
        context.db.orm.run(sql`UPDATE messages SET active_version_id=${id} WHERE id=${id}`);
      }

      const store = Effect.runSync(
        useStore(SystemStore).pipe(Effect.provideService(Database, { store: context }))
      );
      const hits = await Effect.runPromise(
        store.searches({ query: 'pyruvate', limit: 10, kinds: ['note', 'message'] })
      );

      expect(hits.map((hit) => hit.target)).toStrictEqual([{ type: 'note', noteId: 1n }]);

      context.db.orm.run(
        sql`INSERT INTO notes (id,title,title_source,mode,created_at,updated_at) VALUES (2,'Krebs cycle','user','notebook',2,2)`
      );
      context.db.orm.run(
        sql`INSERT INTO messages (id,note_id,role,created_at) VALUES (3,2,'user',3)`
      );
      context.db.orm.run(
        sql`INSERT INTO message_versions (id,message_id,number,origin,status,text,created_at) VALUES (3,3,1,'typed','complete','Acetyl coenzyme A is made from pyruvate after a long series of steps in the matrix.',3)`
      );
      context.db.orm.run(sql`UPDATE messages SET active_version_id=3 WHERE id=3`);

      const limited = await Effect.runPromise(
        store.searches({ query: 'pyruvate', limit: 2, kinds: ['note', 'message'] })
      );

      expect(limited.map((hit) => hit.target)).toStrictEqual([
        { type: 'note', noteId: 1n },
        { type: 'note', noteId: 2n }
      ]);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'passage search retains anchors and ignores superseded documents',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      context.db.orm.run(
        sql`INSERT INTO projects (id,name,created_at,updated_at) VALUES (1,'Science',1,1)`
      );
      context.db.orm.run(
        sql`INSERT INTO sources (id,project_id,origin,kind,mime,name,size_bytes,sha256,created_at) VALUES (1,1,'attachment','text','text/plain','Notes',1,zeroblob(32),1)`
      );
      context.db.orm.run(
        sql`INSERT INTO content_snapshots (id,source_id,extractor_version,meta,created_at) VALUES (1,1,1,'{}',1),(2,1,1,'{}',2),(3,1,1,'{}',3)`
      );
      context.db.orm.run(
        sql`INSERT INTO chunks (id,document_id,ordinal,first_block,last_block,anchor,text,content_hash) VALUES (1,1,0,0,0,'{"type":"page","page":1}','obsolete fossils',zeroblob(32)),(2,2,0,0,0,'{"type":"page","page":2}','current molecules',zeroblob(32)),(3,3,0,0,0,'{"type":"page","page":3}','unpublished atoms',zeroblob(32))`
      );
      context.db.orm.run(
        sql`INSERT INTO source_processing (source_id,revision,request_id,document_id,published_request_id) VALUES (1,1,'request',2,'request')`
      );
      const store = Effect.runSync(
        useStore(SystemStore).pipe(Effect.provideService(Database, { store: context }))
      );

      assert.strictEqual(
        (await Effect.runPromise(store.searches({ query: 'obsolete', limit: 10 }))).length,
        0
      );
      assert.strictEqual(
        (await Effect.runPromise(store.searches({ query: 'unpublished', limit: 10 }))).length,
        0
      );
      const result = await Effect.runPromise(store.searches({ query: 'molecules', limit: 10 }));

      assert.strictEqual(result.length, 1);
      expect(result[0]?.target).toStrictEqual({
        type: 'source',
        sourceId: 1n,
        anchor: { type: 'page', page: 2 }
      });
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'search indexes only current published quiz material and prompts',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      const run = (query: ReturnType<typeof sql>) => context.db.orm.run(query);

      run(
        sql`INSERT INTO projects(id,name,created_at,updated_at) VALUES (1,'Science',1,1),(2,'Other',1,1)`
      );
      run(
        sql`INSERT INTO materials(id,kind,title,created_at,updated_at) VALUES (1,'quiz','Café gravity',1,1)`
      );
      run(
        sql`INSERT INTO material_versions(id,material_id,kind,number,status,created_at) VALUES (1,1,'quiz',1,'draft',1)`
      );
      run(sql`INSERT INTO material_quiz_versions(version_id) VALUES (1)`);
      run(
        sql`INSERT INTO material_quiz_questions(id,version_id,position,kind,prompt,explanation) VALUES (1,1,0,'open','Orbital motion','Secret explanation')`
      );
      run(
        sql`INSERT INTO material_quiz_open_answers(question_id,reference_answer) VALUES (1,'Secret reference')`
      );
      const store = Effect.runSync(
        useStore(SystemStore).pipe(Effect.provideService(Database, { store: context }))
      );
      const find = (query: string, project?: bigint) =>
        Effect.runPromise(store.searches({ query, limit: 10, project: project as never }));

      assert.strictEqual((await find('orbital')).length, 0);
      run(sql`UPDATE material_versions SET status='published',published_at=2 WHERE id=1`);
      expect(
        (await find('cafe')).map((hit) =>
          hit.target.type === 'material' ? hit.target.materialKind : hit.kind
        )
      ).toStrictEqual(['quiz']);
      expect((await find('orbital')).map((hit) => hit.kind)).toStrictEqual(['question']);
      assert.strictEqual((await find('secret')).length, 0);
      assert.strictEqual((await find('orbital', 2n)).length, 0);
      run(sql`UPDATE materials SET archived_at=3 WHERE id=1`);
      assert.strictEqual((await find('orbital')).length, 0);
      run(sql`UPDATE materials SET archived_at=NULL WHERE id=1`);
      assert.strictEqual((await find('orbital')).length, 1);
      run(sql`UPDATE materials SET title='Renamed nebula',updated_at=4 WHERE id=1`);
      assert.strictEqual((await find('cafe')).length, 0);
      assert.strictEqual((await find('nebula')).length, 1);
      run(
        sql`INSERT INTO material_versions(id,material_id,kind,number,status,created_at) VALUES (2,1,'quiz',2,'draft',4)`
      );
      run(sql`INSERT INTO material_quiz_versions(version_id) VALUES (2)`);
      run(
        sql`INSERT INTO material_quiz_questions(id,version_id,position,kind,prompt,explanation) VALUES (2,2,0,'open','Quantum "lumière"','Hidden')`
      );
      run(
        sql`INSERT INTO material_quiz_open_answers(question_id,reference_answer) VALUES (2,'Private')`
      );
      assert.strictEqual((await find('quantum')).length, 0);
      run(sql`UPDATE material_versions SET status='published',published_at=5 WHERE id=2`);
      assert.strictEqual((await find('orbital')).length, 0);
      const hits = await find('quantum "lumiere"');

      assert.strictEqual(hits.length, 1);
      expect(hits[0]?.target).toStrictEqual({
        type: 'question',
        materialId: 1n,
        versionId: 2n,
        questionId: 2n
      });
      assert.throws(() => run(sql`DELETE FROM materials WHERE id=1`));
      assert.strictEqual((await find('quantum')).length, 1);
      run(sql`DELETE FROM projects WHERE id=1`);
      assert.strictEqual((await find('quantum')).length, 1);
      assert.strictEqual(
        context.db.orm.all(sql`SELECT rowid FROM catalog_fts WHERE kind IN ('material','question')`)
          .length,
        2
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'bounded global Material search fills results past archived matches and uses canonical identities',
  async ({ databases, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      const run = (query: ReturnType<typeof sql>) => context.db.orm.run(query);

      run(sql`INSERT INTO materials(id,kind,title,created_at,updated_at)
      VALUES (1,'flashcards','GlobalReaderToken',1,1),(2,'flashcards','GlobalReaderToken',1,1),(3,'flashcards','GlobalReaderToken',1,1)`);
      run(sql`INSERT INTO material_versions(id,material_id,kind,number,status,created_at)
      VALUES (1,1,'flashcards',1,'draft',1),(2,2,'flashcards',1,'draft',1),(3,3,'flashcards',1,'draft',1)`);
      context.db.exec(
        `INSERT INTO material_flashcard_versions(version_id,material_id) SELECT id,material_id FROM material_versions v WHERE id IN (1,2,3) AND NOT EXISTS(SELECT 1 FROM material_flashcard_versions f WHERE f.version_id=v.id); INSERT INTO material_card_identities(id,material_id) SELECT DISTINCT material_id,material_id FROM material_versions v WHERE id IN (1,2,3) AND NOT EXISTS(SELECT 1 FROM material_card_identities c WHERE c.id=v.material_id); INSERT INTO material_flashcard_entries(version_id,material_id,card_id,position,front,back) SELECT id,material_id,material_id,0,'graph TD; A-->B','Answer' FROM material_versions WHERE id=1; INSERT INTO material_flashcard_entries(version_id,material_id,card_id,position,front,back) SELECT id,material_id,material_id,0,'graph TD; A-->B','Answer' FROM material_versions WHERE id=2; INSERT INTO material_flashcard_entries(version_id,material_id,card_id,position,front,back) SELECT id,material_id,material_id,0,'graph TD; A-->B','Answer' FROM material_versions WHERE id=3`
      );
      run(sql`UPDATE material_versions SET status='published',published_at=2`);
      run(sql`UPDATE materials SET archived_at=3 WHERE id=1`);
      const store = Effect.runSync(
        useStore(SystemStore).pipe(Effect.provideService(Database, { store: context }))
      );
      const find = () =>
        Effect.runPromise(
          store.searches({ query: 'GlobalReaderToken', kinds: ['material'], limit: 1 })
        );
      const hits = await find();

      assert.strictEqual(hits.length, 1);
      expect(hits[0]?.target).toStrictEqual({
        type: 'material',
        materialId: 2n,
        versionId: 2n,
        materialKind: 'flashcards'
      });
      expect(await find()).toStrictEqual(hits);
      const tied = await Effect.runPromise(
        store.searches({ query: 'GlobalReaderToken', kinds: ['material'], limit: 2 })
      );

      expect(tied.map((hit) => hit.target)).toStrictEqual([
        { type: 'material', materialId: 2n, versionId: 2n, materialKind: 'flashcards' },
        { type: 'material', materialId: 3n, versionId: 3n, materialKind: 'flashcards' }
      ]);
      run(
        sql`INSERT INTO projects(id,name,created_at,updated_at) VALUES (1,'Scope',1,1),(2,'Other',1,1),(3,'Later match',1,1)`
      );
      run(sql`INSERT INTO project_materials(project_id,material_id) VALUES (1,2),(3,3)`);
      expect(
        await Effect.runPromise(
          store.searches({
            query: 'GlobalReaderToken',
            kinds: ['material'],
            limit: 1,
            project: 1n as never
          })
        )
      ).toStrictEqual(hits);
      expect(
        (
          await Effect.runPromise(
            store.searches({
              query: 'GlobalReaderToken',
              kinds: ['material'],
              limit: 1,
              project: 3n as never
            })
          )
        ).map((hit) => hit.target)
      ).toStrictEqual([
        { type: 'material', materialId: 3n, versionId: 3n, materialKind: 'flashcards' }
      ]);
      expect(
        await Effect.runPromise(
          store.searches({
            query: 'GlobalReaderToken',
            kinds: ['material'],
            limit: 1,
            project: 2n as never
          })
        )
      ).toStrictEqual([]);
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);

test.server.stable(
  'authored search uses the independent document identity and only its visible published head',
  async ({ databases, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const location = await databases();
    const context = new ServerContext(await location.open());

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const documents = yield* Pages;
          const document = yield* documents.create({
            createKey: 'search-document',
            title: 'Independent notes',
            document: deletionDocument('Obsolete passage token'),
            inputs: [],
            citations: []
          });
          const base = document.version!;

          yield* documents.save({
            pageId: document.id,
            expectedVersionId: base.id,
            key: 'search-edit',
            document: deletionDocument('HeadOnlySearchToken')
          });
          const store = yield* useStore(SystemStore);

          expect(
            yield* store.searches({ query: 'Obsolete', kinds: ['page'], limit: 10 })
          ).toStrictEqual([]);
          const hits = yield* store.searches({
            query: 'HeadOnlySearchToken',
            kinds: ['page'],
            limit: 10
          });

          assert.strictEqual(hits.length, 1);
          assert.ok(hits[0].kind === 'page');
          expect(hits[0].target).toStrictEqual({ type: 'page', pageId: document.id });
          yield* documents.archive({ id: document.id, archived: true });
          expect(
            yield* store.searches({ query: 'HeadOnlySearchToken', kinds: ['page'], limit: 10 })
          ).toStrictEqual([]);
        }).pipe(Effect.provide(Pages.layer), Effect.provideService(Database, { store: context }))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
