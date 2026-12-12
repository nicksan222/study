import { Test } from '@nestjs/testing';
import { describe, expect, onTestFinished, test } from 'vite-plus/test';

import { BackupsService } from '#core/backups/backups.service';
import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';
import type { SQL } from '#core/database/index';
import { ChangeStreamService } from '#core/live/change-stream.service';
import { WorkflowControlService } from '#core/workflows/workflow-control.service';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import type { ProjectId } from '../api/ids.ts';
import type { SearchInput } from './dto/search.dto.ts';
import { SystemRepository } from './system.repository.ts';
import { SystemService } from './system.service.ts';

async function open() {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [
      SystemService,
      SystemRepository,
      ChangeStreamService,
      { provide: BackupsService, useValue: {} },
      { provide: WorkflowControlService, useValue: { workersRunning: () => false } }
    ]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();
  const database = module.get(DatabaseService);
  const system = module.get(SystemService);

  return {
    system,
    run: (...queries: SQL[]) =>
      database.transaction([], (tx) => {
        for (const query of queries) tx.orm.run(query);
      }),
    find: (input: Partial<SearchInput> & { query: string }) =>
      system.search({ limit: 10, ...input }).hits,
    scope: () => database.read((tx) => system.backupScope(tx))
  };
}

function project(id: bigint): ProjectId {
  return id as ProjectId;
}

describe('SystemService search', () => {
  test('reads bounded project and source matches', async () => {
    const { run, find } = await open();

    run(
      sql`INSERT INTO projects (id,name,created_at,updated_at) VALUES (1,'Physics',1,2)`,
      sql`INSERT INTO sources (id,project_id,origin,kind,mime,name,size_bytes,sha256,created_at) VALUES (1,1,'attachment','text','text/plain','Physics notes',1,zeroblob(32),3)`
    );

    expect(
      find({ query: 'physics' })
        .map((hit) => hit.kind)
        .sort()
    ).toStrictEqual(['project', 'source']);
    expect(find({ query: 'physics', kinds: ['source'] })).toMatchObject([
      { kind: 'source', title: 'Physics notes', context: 'Physics', fileKind: 'text' }
    ]);
    expect(find({ query: '!!!' })).toStrictEqual([]);
    expect(find({ query: 'physics', limit: 1 })).toHaveLength(1);
  });

  test('note title search follows separated token prefixes through rename and deletion', async () => {
    const { run, find } = await open();
    const search = (query: string) => find({ query, kinds: ['note'] }).map((hit) => hit.title);

    run(sql`INSERT INTO notes (id,title,title_source,mode,created_at,updated_at)
      VALUES (1,'Cellular energy and respiration','user','notebook',1,1)`);
    expect(search('cell resp')).toStrictEqual(['Cellular energy and respiration']);

    run(sql`UPDATE notes SET title='Lunar orbital phases' WHERE id=1`);
    expect(search('cell resp')).toStrictEqual([]);
    expect(search('lun phas')).toStrictEqual(['Lunar orbital phases']);

    run(sql`DELETE FROM notes WHERE id=1`);
    // Reusing the identity exposes any stale hit that the missing-note filter would hide.
    run(sql`INSERT INTO notes (id,title,title_source,mode,created_at,updated_at)
      VALUES (1,'Different topic','user','notebook',2,2)`);
    expect(search('lun phas')).toStrictEqual([]);
  });

  test('a note whose title and messages both match is one result', async () => {
    const { run, find } = await open();
    const message = (id: number, noteId: number, text: string) =>
      run(
        sql`INSERT INTO messages (id,note_id,role,created_at) VALUES (${id},${noteId},'user',${id})`,
        sql`INSERT INTO message_versions (id,message_id,number,origin,status,text,created_at) VALUES (${id},${id},1,'typed','complete',${text},${id})`,
        sql`UPDATE messages SET active_version_id=${id} WHERE id=${id}`
      );
    const targets = (limit: number) =>
      find({ query: 'pyruvate', limit, kinds: ['note', 'message'] }).map((hit) => hit.target);

    run(
      sql`INSERT INTO notes (id,title,title_source,mode,created_at,updated_at) VALUES (1,'Cellular respiration','user','notebook',1,1)`
    );
    message(1, 1, 'Glycolysis splits glucose into two pyruvate.');
    message(2, 1, 'Each pyruvate enters the mitochondrion.');
    expect(targets(10)).toStrictEqual([{ type: 'note', noteId: 1n }]);
    run(
      sql`INSERT INTO notes (id,title,title_source,mode,created_at,updated_at) VALUES (2,'Krebs cycle','user','notebook',2,2)`
    );
    message(3, 2, 'Acetyl coenzyme A is made from pyruvate after a long series of steps.');
    expect(targets(2)).toStrictEqual([
      { type: 'note', noteId: 1n },
      { type: 'note', noteId: 2n }
    ]);
  });

  test('passages keep their anchor and only the published document is searched', async () => {
    const { run, find } = await open();

    run(
      sql`INSERT INTO projects (id,name,created_at,updated_at) VALUES (1,'Science',1,1)`,
      sql`INSERT INTO sources (id,project_id,origin,kind,mime,name,size_bytes,sha256,created_at) VALUES (1,1,'attachment','text','text/plain','Notes',1,zeroblob(32),1)`,
      sql`INSERT INTO content_snapshots (id,source_id,extractor_version,meta,created_at) VALUES (1,1,1,'{}',1),(2,1,1,'{}',2),(3,1,1,'{}',3)`,
      sql`INSERT INTO chunks (id,document_id,ordinal,first_block,last_block,anchor,text,content_hash) VALUES (1,1,0,0,0,'{"type":"page","page":1}','obsolete fossils',zeroblob(32)),(2,2,0,0,0,'{"type":"page","page":2}','current molecules',zeroblob(32)),(3,3,0,0,0,'{"type":"page","page":3}','unpublished atoms',zeroblob(32))`,
      sql`INSERT INTO source_processing (source_id,revision,request_id,document_id,published_request_id) VALUES (1,1,'request',2,'request')`
    );

    expect(find({ query: 'obsolete' })).toStrictEqual([]);
    expect(find({ query: 'unpublished' })).toStrictEqual([]);
    expect(find({ query: 'molecules' }).map((hit) => hit.target)).toStrictEqual([
      { type: 'source', sourceId: 1n, anchor: { type: 'page', page: 2 } }
    ]);
  });

  test('only the current published quiz and its prompts are found', async () => {
    const { run, find } = await open();
    const count = (query: string, scope?: bigint) =>
      find({ query, project: scope === undefined ? undefined : project(scope) }).length;

    run(
      sql`INSERT INTO projects(id,name,created_at,updated_at) VALUES (1,'Science',1,1),(2,'Other',1,1)`,
      sql`INSERT INTO materials(id,kind,title,created_at,updated_at) VALUES (1,'quiz','Café gravity',1,1)`,
      sql`INSERT INTO material_versions(id,material_id,kind,number,status,created_at) VALUES (1,1,'quiz',1,'draft',1)`,
      sql`INSERT INTO material_quiz_versions(version_id) VALUES (1)`,
      sql`INSERT INTO material_quiz_questions(id,version_id,position,kind,prompt,explanation) VALUES (1,1,0,'open','Orbital motion','Secret explanation')`,
      sql`INSERT INTO material_quiz_open_answers(question_id,reference_answer) VALUES (1,'Secret reference')`
    );
    expect(count('orbital')).toBe(0);
    run(sql`UPDATE material_versions SET status='published',published_at=2 WHERE id=1`);
    expect(find({ query: 'cafe' }).map((hit) => hit.target)).toStrictEqual([
      { type: 'material', materialId: 1n, versionId: 1n, materialKind: 'quiz' }
    ]);
    expect(find({ query: 'orbital' }).map((hit) => hit.kind)).toStrictEqual(['question']);
    expect(count('secret')).toBe(0);
    expect(count('orbital', 2n)).toBe(0);
    run(sql`UPDATE materials SET archived_at=3 WHERE id=1`);
    expect(count('orbital')).toBe(0);
    run(
      sql`UPDATE materials SET archived_at=NULL WHERE id=1`,
      sql`UPDATE materials SET title='Renamed nebula',updated_at=4 WHERE id=1`
    );
    expect(count('orbital')).toBe(1);
    expect(count('cafe')).toBe(0);
    expect(count('nebula')).toBe(1);
    run(
      sql`INSERT INTO material_versions(id,material_id,kind,number,status,created_at) VALUES (2,1,'quiz',2,'draft',4)`,
      sql`INSERT INTO material_quiz_versions(version_id) VALUES (2)`,
      sql`INSERT INTO material_quiz_questions(id,version_id,position,kind,prompt,explanation) VALUES (2,2,0,'open','Quantum "lumière"','Hidden')`,
      sql`INSERT INTO material_quiz_open_answers(question_id,reference_answer) VALUES (2,'Private')`
    );
    expect(count('quantum')).toBe(0);
    run(sql`UPDATE material_versions SET status='published',published_at=5 WHERE id=2`);
    expect(count('orbital')).toBe(0);
    expect(find({ query: 'quantum "lumiere"' }).map((hit) => hit.target)).toStrictEqual([
      { type: 'question', materialId: 1n, versionId: 2n, questionId: 2n }
    ]);
  });

  test('a bounded material search fills past archived matches and honours the project', async () => {
    const { run, find } = await open();
    const targets = (limit: number, scope?: bigint) =>
      find({
        query: 'GlobalReaderToken',
        kinds: ['material'],
        limit,
        project: scope === undefined ? undefined : project(scope)
      }).map((hit) => hit.target);
    const material = (id: bigint) => ({
      type: 'material',
      materialId: id,
      versionId: id,
      materialKind: 'flashcards'
    });

    run(
      sql`INSERT INTO materials(id,kind,title,created_at,updated_at) VALUES (1,'flashcards','GlobalReaderToken',1,1),(2,'flashcards','GlobalReaderToken',1,1),(3,'flashcards','GlobalReaderToken',1,1)`,
      sql`INSERT INTO material_versions(id,material_id,kind,number,status,created_at) VALUES (1,1,'flashcards',1,'draft',1),(2,2,'flashcards',1,'draft',1),(3,3,'flashcards',1,'draft',1)`,
      sql`INSERT INTO material_flashcard_versions(version_id,material_id) SELECT id,material_id FROM material_versions v WHERE NOT EXISTS(SELECT 1 FROM material_flashcard_versions f WHERE f.version_id=v.id)`,
      sql`INSERT INTO material_card_identities(id,material_id) SELECT material_id,material_id FROM material_versions v WHERE NOT EXISTS(SELECT 1 FROM material_card_identities c WHERE c.id=v.material_id)`,
      sql`INSERT INTO material_flashcard_entries(version_id,material_id,card_id,position,front,back) SELECT id,material_id,material_id,0,'Front','Answer' FROM material_versions`,
      sql`UPDATE material_versions SET status='published',published_at=2`,
      sql`UPDATE materials SET archived_at=3 WHERE id=1`
    );
    expect(targets(1)).toStrictEqual([material(2n)]);
    expect(targets(2)).toStrictEqual([material(2n), material(3n)]);
    run(
      sql`INSERT INTO projects(id,name,created_at,updated_at) VALUES (1,'Scope',1,1),(2,'Other',1,1),(3,'Later match',1,1)`,
      sql`INSERT INTO project_materials(project_id,material_id) VALUES (1,2),(3,3)`
    );
    expect(targets(1, 1n)).toStrictEqual([material(2n)]);
    expect(targets(1, 3n)).toStrictEqual([material(3n)]);
    expect(targets(1, 2n)).toStrictEqual([]);
  });
});

describe('SystemService', () => {
  test('owns the backup scope and blocks a restore while deletions are pending', async () => {
    const { system, run, scope } = await open();

    run(sql`INSERT INTO projects (id,name,created_at,updated_at) VALUES (1,'Physics',1,2)`);
    expect(scope()).toMatchObject({ collections: 1, sources: 0, tombstones: 0 });
    expect(system.backupRestoreBlocked(scope())).toBe(false);
    expect(system.backupRestoreBlocked({ ...scope(), tombstones: 1 })).toBe(true);
    expect(system.backupRestoreBlocked({ ...scope(), historyPrunes: 1 })).toBe(true);
  });

  test('reports disabled workers and rejects requests to start them', async () => {
    const { system } = await open();

    expect(system.health()).toStrictEqual({
      protocolVersion: 1,
      workersRunning: false,
      testMode: false
    });
    expect(() => system.startWorkers()).toThrow(
      expect.objectContaining({
        kind: 'unsupported',
        message: 'Workers are disabled for this process'
      })
    );
  });
});
