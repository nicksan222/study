import type { SearchInput } from '@study/contracts';
import { sql } from '@study/db';
import { transaction } from '@study/server';
import type { Database } from '@study/server';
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
import type { Effect } from 'effect';
import { Layer } from 'effect';

import { Pages } from '#server/features/pages/index';
import { deletionDocument } from '#testing/material-deletion';

import { SystemStore } from './index.ts';

/** Search through the system store, one transaction per call. */
function searching(run: <A, E>(effect: Effect.Effect<A, E, Database>) => Promise<A>) {
  return (input: SearchInput) => run(transaction((tx) => tx.store(SystemStore).search(input)));
}

/** The system store over a fresh database, with raw SQL seeding on the same connection. */
async function openSearch(feature: test.server.Context['feature']) {
  const host = await feature(Layer.empty);

  return {
    host,
    search: searching(host.run),
    run: (query: ReturnType<typeof sql>) => host.context.db.orm.run(query)
  };
}

test.server.stable(
  'search reads bounded project and source projections from SQLite',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const { search, run } = await openSearch(feature);

    run(sql`INSERT INTO projects (id,name,created_at,updated_at) VALUES (1,'Physics',1,2)`);
    run(
      sql`INSERT INTO sources (id,project_id,origin,kind,mime,name,size_bytes,sha256,created_at) VALUES (1,1,'attachment','text','text/plain','Physics notes',1,zeroblob(32),3)`
    );
    const result = await search({ query: 'physics', limit: 10 });

    expect(result.map((hit) => hit.kind).sort()).toStrictEqual(['project', 'source']);
    expect(
      (await search({ query: 'physics', limit: 10, kinds: ['source'] })).map((hit) => hit.kind)
    ).toStrictEqual(['source']);
    assert.strictEqual((await search({ query: '!!!', limit: 10 })).length, 0);
    assert.strictEqual((await search({ query: 'physics', limit: 1 })).length, 1);
  }
);

test.server.stable(
  'a note whose body and sections both match is one search result',
  async ({ feature, expect }) => {
    const { search, run } = await openSearch(feature);
    const message = (id: number, noteId: number, text: string) => {
      run(
        sql`INSERT INTO messages (id,note_id,role,created_at) VALUES (${id},${noteId},'user',${id})`
      );
      run(
        sql`INSERT INTO message_versions (id,message_id,number,origin,status,text,created_at) VALUES (${id},${id},1,'typed','complete',${text},${id})`
      );
      run(sql`UPDATE messages SET active_version_id=${id} WHERE id=${id}`);
    };
    const find = (limit: number) =>
      search({ query: 'pyruvate', limit, kinds: ['note', 'message'] });

    run(
      sql`INSERT INTO notes (id,title,title_source,mode,created_at,updated_at) VALUES (1,'Cellular respiration','user','notebook',1,1)`
    );
    message(1, 1, 'Glycolysis splits glucose into two pyruvate.');
    message(2, 1, 'Each pyruvate enters the mitochondrion.');

    expect((await find(10)).map((hit) => hit.target)).toStrictEqual([{ type: 'note', noteId: 1n }]);

    run(
      sql`INSERT INTO notes (id,title,title_source,mode,created_at,updated_at) VALUES (2,'Krebs cycle','user','notebook',2,2)`
    );
    message(
      3,
      2,
      'Acetyl coenzyme A is made from pyruvate after a long series of steps in the matrix.'
    );

    expect((await find(2)).map((hit) => hit.target)).toStrictEqual([
      { type: 'note', noteId: 1n },
      { type: 'note', noteId: 2n }
    ]);
  }
);

test.server.stable(
  'passage search retains anchors and ignores superseded documents',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { search, run } = await openSearch(feature);

    run(sql`INSERT INTO projects (id,name,created_at,updated_at) VALUES (1,'Science',1,1)`);
    run(
      sql`INSERT INTO sources (id,project_id,origin,kind,mime,name,size_bytes,sha256,created_at) VALUES (1,1,'attachment','text','text/plain','Notes',1,zeroblob(32),1)`
    );
    run(
      sql`INSERT INTO content_snapshots (id,source_id,extractor_version,meta,created_at) VALUES (1,1,1,'{}',1),(2,1,1,'{}',2),(3,1,1,'{}',3)`
    );
    run(
      sql`INSERT INTO chunks (id,document_id,ordinal,first_block,last_block,anchor,text,content_hash) VALUES (1,1,0,0,0,'{"type":"page","page":1}','obsolete fossils',zeroblob(32)),(2,2,0,0,0,'{"type":"page","page":2}','current molecules',zeroblob(32)),(3,3,0,0,0,'{"type":"page","page":3}','unpublished atoms',zeroblob(32))`
    );
    run(
      sql`INSERT INTO source_processing (source_id,revision,request_id,document_id,published_request_id) VALUES (1,1,'request',2,'request')`
    );

    assert.strictEqual((await search({ query: 'obsolete', limit: 10 })).length, 0);
    assert.strictEqual((await search({ query: 'unpublished', limit: 10 })).length, 0);
    const result = await search({ query: 'molecules', limit: 10 });

    assert.strictEqual(result.length, 1);
    expect(result[0]?.target).toStrictEqual({
      type: 'source',
      sourceId: 1n,
      anchor: { type: 'page', page: 2 }
    });
  }
);

test.server.stable(
  'search indexes only current published quiz material and prompts',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { host, search, run } = await openSearch(feature);
    const find = (query: string, project?: bigint) =>
      search({ query, limit: 10, project: project as never });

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
      host.context.db.orm.all(
        sql`SELECT rowid FROM catalog_fts WHERE kind IN ('material','question')`
      ).length,
      2
    );
  }
);

test.server.stable(
  'bounded global Material search fills results past archived matches and uses canonical identities',
  async ({ feature, assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const { host, search, run } = await openSearch(feature);
    const find = (limit: number, project?: bigint) =>
      search({
        query: 'GlobalReaderToken',
        kinds: ['material'],
        limit,
        project: project as never
      });
    const material = (id: bigint) => ({
      type: 'material',
      materialId: id,
      versionId: id,
      materialKind: 'flashcards'
    });

    run(sql`INSERT INTO materials(id,kind,title,created_at,updated_at)
      VALUES (1,'flashcards','GlobalReaderToken',1,1),(2,'flashcards','GlobalReaderToken',1,1),(3,'flashcards','GlobalReaderToken',1,1)`);
    run(sql`INSERT INTO material_versions(id,material_id,kind,number,status,created_at)
      VALUES (1,1,'flashcards',1,'draft',1),(2,2,'flashcards',1,'draft',1),(3,3,'flashcards',1,'draft',1)`);
    host.context.db.exec(
      `INSERT INTO material_flashcard_versions(version_id,material_id) SELECT id,material_id FROM material_versions v WHERE id IN (1,2,3) AND NOT EXISTS(SELECT 1 FROM material_flashcard_versions f WHERE f.version_id=v.id); INSERT INTO material_card_identities(id,material_id) SELECT DISTINCT material_id,material_id FROM material_versions v WHERE id IN (1,2,3) AND NOT EXISTS(SELECT 1 FROM material_card_identities c WHERE c.id=v.material_id); INSERT INTO material_flashcard_entries(version_id,material_id,card_id,position,front,back) SELECT id,material_id,material_id,0,'graph TD; A-->B','Answer' FROM material_versions WHERE id=1; INSERT INTO material_flashcard_entries(version_id,material_id,card_id,position,front,back) SELECT id,material_id,material_id,0,'graph TD; A-->B','Answer' FROM material_versions WHERE id=2; INSERT INTO material_flashcard_entries(version_id,material_id,card_id,position,front,back) SELECT id,material_id,material_id,0,'graph TD; A-->B','Answer' FROM material_versions WHERE id=3`
    );
    run(sql`UPDATE material_versions SET status='published',published_at=2`);
    run(sql`UPDATE materials SET archived_at=3 WHERE id=1`);
    const hits = await find(1);

    assert.strictEqual(hits.length, 1);
    expect(hits[0]?.target).toStrictEqual(material(2n));
    expect(await find(1)).toStrictEqual(hits);
    expect((await find(2)).map((hit) => hit.target)).toStrictEqual([material(2n), material(3n)]);
    run(
      sql`INSERT INTO projects(id,name,created_at,updated_at) VALUES (1,'Scope',1,1),(2,'Other',1,1),(3,'Later match',1,1)`
    );
    run(sql`INSERT INTO project_materials(project_id,material_id) VALUES (1,2),(3,3)`);
    expect(await find(1, 1n)).toStrictEqual(hits);
    expect((await find(1, 3n)).map((hit) => hit.target)).toStrictEqual([material(3n)]);
    expect(await find(1, 2n)).toStrictEqual([]);
  }
);

test.server.stable(
  'authored search uses the independent document identity and only its visible published head',
  async ({ feature, expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const host = await feature(Pages.layer);
    const documents = await host.use(Pages);
    const search = searching(host.run);
    const find = (query: string) => search({ query, kinds: ['page'], limit: 10 });
    const document = await documents.create({
      createKey: 'search-document',
      title: 'Independent notes',
      document: deletionDocument('Obsolete passage token'),
      inputs: [],
      citations: []
    });

    await documents.save({
      pageId: document.id,
      expectedVersionId: document.version!.id,
      key: 'search-edit',
      document: deletionDocument('HeadOnlySearchToken')
    });

    expect(await find('Obsolete')).toStrictEqual([]);
    const hits = await find('HeadOnlySearchToken');

    assert.strictEqual(hits.length, 1);
    assert.ok(hits[0].kind === 'page');
    expect(hits[0].target).toStrictEqual({ type: 'page', pageId: document.id });
    await documents.archive({ id: document.id, archived: true });
    expect(await find('HeadOnlySearchToken')).toStrictEqual([]);
  }
);
