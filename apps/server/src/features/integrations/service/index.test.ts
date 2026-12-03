import { sql } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises integration imports through real SQLite HTTP and Workflow execution.     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies publication replay restart recovery and cancellation.                         │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Tests use production services and real temporary database ownership and listeners.       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { promisified } from '@study/server';
import { test } from '@study/testing';
import { Effect } from 'effect';

import { Integrations } from '#server/features/integrations/index';
import { Notes } from '#server/features/notes/index';
import { Pages } from '#server/features/pages/index';
import { Projects } from '#server/features/projects/index';
import { Sources } from '#server/features/sources/index';
import { awaitSnapshot } from '#testing/live-queries';
import { withTestPublication } from '#testing/publication';

const encode = (text: string) => Buffer.from(text).toString('base64');

const input = (text = '# Cells\n\nSee [[DNA]].') => ({
  providerId: 'obsidian',
  sourceKey: 'Biology',
  files: [
    { path: 'Cells.md', content: encode(text) },
    { path: 'DNA.md', content: encode('# DNA\n\nGenetic material.') }
  ]
});

/** The app's import-related services as promises, with a bounded wait for a settled import. */
async function openImports(server: test.server.Context['server']) {
  const { run } = server;
  const bind = <S extends object>(service: S) =>
    promisified(service, (effect) => run(effect as Effect.Effect<never, unknown, never>));
  const integrations = bind(await run(Integrations));

  return {
    integrations,
    notes: bind(await run(Notes)),
    pages: bind(await run(Pages)),
    projects: bind(await run(Projects)),
    sources: bind(await run(Sources)),
    settled: (id: Parameters<typeof integrations.import>[0]['id']) =>
      run(
        Effect.flatMap(Integrations, (service) =>
          awaitSnapshot(service.import({ id }), (value) => value.status !== 'running')
        ),
        { signal: AbortSignal.timeout(20000) }
      ),
    noteCount: async () =>
      (await run(Notes.use((notes) => notes.notes({ limit: 100 })))).items.length,
    pageCount: async () =>
      (await run(Pages.use((pages) => pages.pages({ limit: 100, archived: false })))).items.length
  };
}

test.server.stable(
  'imports through real HTTP RPC and native Workflow into editable note documents',
  async ({ rpc, expect, observeUntil, snapshotValues }) => {
    const { client } = rpc;
    const call = rpc.runPromise;

    await rpc.app.workers.start();
    const preview = await call(client['integrations.previewImport'](input()));

    expect(preview.status).toBe('preview');
    expect((await call(client['notes.notes']({ limit: 100 }))).items).toHaveLength(0);
    await call(client['integrations.startImport']({ id: preview.id, excludedKeys: [] }));
    const result = await call(
      observeUntil(
        snapshotValues(client['integrations.import.live']({ id: preview.id })),
        (value) => value.status !== 'running'
      ).pipe(Effect.timeout('20 seconds'))
    );

    expect(result.status).toBe('completed');
    expect(result.items.map((item) => item.status)).toEqual(['imported', 'imported']);
    expect(await call(client['integrations.imports']({ limit: 1 }))).toEqual([result]);
    const notes = await call(client['notes.notes']({ limit: 100 }));

    expect(notes.items.map((note) => note.title).sort()).toEqual(['Cells', 'DNA']);
    const docs = await call(client['pages.pages']({ limit: 100, archived: false }));
    const cells = docs.items.find((doc) => doc.title === 'Cells')!;
    const original = (await call(client['pages.page']({ id: cells.id }))).version!;
    const text = original.document.blocks.map((block) => block.text).join('\n');

    expect(text).toContain('Cells');
    expect(text).toContain('DNA');
    expect(JSON.stringify(original.document)).toContain('"type":"link"');
    const edit = await call(
      client['pages.save']({
        pageId: cells.id,
        expectedVersionId: original.id,
        key: crypto.randomUUID(),
        document: original.document
      })
    );

    expect(edit.outcome).toBe('saved');
  }
);

test.server.stable(
  'resumes a cancelled import after destination reservation without duplicate notes',
  async ({ server, expect }) => {
    const { integrations, settled, noteCount } = await openImports(server);
    const preview = await integrations.previewImport(input());

    await integrations.startImport({ id: preview.id, excludedKeys: [] });
    await server.run(
      Effect.flatMap(Integrations, (service) =>
        withTestPublication(
          server.store,
          service.reserveImport({ id: preview.id, attempt: 1 }).pipe(Effect.asVoid)
        )
      )
    );
    const reserved = await integrations.import({ id: preview.id });

    expect(reserved.items.every((item) => item.noteId !== null)).toBe(true);
    await integrations.cancelImport({ id: preview.id });
    const resumed = await integrations.retryImport({ id: preview.id });

    expect(resumed.status).toBe('running');
    expect(resumed.attempt).toBe(2);
    await server.app.workers.start();
    const state = await settled(preview.id);

    expect(state.status).toBe('completed');
    expect(state.items.map((item) => item.noteId)).toEqual(
      reserved.items.map((item) => item.noteId)
    );
    expect(state.items.every((item) => item.status === 'imported')).toBe(true);
    expect(await noteCount()).toBe(2);
  }
);

test.server.stable(
  'reports changed link destinations for review when previously excluded notes are included',
  async ({ server, expect }) => {
    const { integrations, settled } = await openImports(server);

    await server.app.workers.start();
    const first = await integrations.previewImport(input());

    await integrations.startImport({ id: first.id, excludedKeys: ['DNA.md'] });
    expect((await settled(first.id)).items.map((item) => item.status)).toEqual([
      'imported',
      'excluded'
    ]);
    const second = await integrations.previewImport(input());

    await integrations.startImport({ id: second.id, excludedKeys: [] });
    expect((await settled(second.id)).items.map((item) => item.status)).toEqual([
      'conflict',
      'imported'
    ]);
  }
);

test.server.stable(
  'shares one retained attachment Source across notes in the same vault import',
  async ({ server, expect }) => {
    const { integrations, notes, sources, settled } = await openImports(server);

    await server.app.workers.start();
    const preview = await integrations.previewImport({
      providerId: 'obsidian',
      sourceKey: 'Shared attachment',
      files: [
        { path: 'A.md', content: encode('# A\n\n![[shared.txt]]') },
        { path: 'B.md', content: encode('# B\n\n![[shared.txt]]') },
        { path: 'shared.txt', content: encode('One original attachment.') }
      ]
    });

    await integrations.startImport({ id: preview.id, excludedKeys: [] });
    const state = await settled(preview.id);

    expect(state.status).toBe('completed');

    for (const item of state.items) {
      const thread = await notes.thread({ noteId: item.noteId!, limit: 100 });

      expect(
        thread.items.flatMap((message) => message.parts).map((part) => part.sourceName)
      ).toContain('shared.txt');
    }

    expect(
      (await sources.sources({ limit: 100 })).items.map((source) => source.name).sort()
    ).toEqual(['A.md', 'B.md', 'shared.txt']);
  }
);

test.server.stable(
  'replays a start, resumes after restart, skips unchanged notes and reports changed-note conflicts',
  async ({ server, expect }) => {
    const first = await openImports(server);
    const preview = await first.integrations.previewImport(input());

    await first.integrations.startImport({ id: preview.id, excludedKeys: [] });
    await server.reopen();
    const { integrations, settled, noteCount, pageCount } = await openImports(server);

    await server.app.workers.start();
    expect((await settled(preview.id)).items.every((item) => item.status === 'imported')).toBe(
      true
    );
    await integrations.startImport({ id: preview.id, excludedKeys: [] });
    const next = await integrations.previewImport(input('# Changed externally'));

    await integrations.startImport({ id: next.id, excludedKeys: [] });
    expect((await settled(next.id)).items.map((item) => item.status)).toEqual([
      'conflict',
      'unchanged'
    ]);
    expect(await noteCount()).toBe(2);
    expect(await pageCount()).toBe(2);
  }
);

test.server.stable(
  'cancels before publication and excludes selected notes without creating notes',
  async ({ server, expect }) => {
    const { integrations, noteCount } = await openImports(server);
    const preview = await integrations.previewImport(input());

    await integrations.startImport({ id: preview.id, excludedKeys: ['DNA.md'] });
    const cancelled = await integrations.cancelImport({ id: preview.id });

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.items.find((item) => item.key === 'DNA.md')?.status).toBe('excluded');
    expect(await noteCount()).toBe(0);
  }
);

test.server.stable(
  'can cancel and settle an import after its destination project is deleted',
  async ({ server, expect }) => {
    const { integrations, projects, settled, noteCount } = await openImports(server);
    const project = await projects.createProject({ name: 'Temporary destination' });
    const preview = await integrations.previewImport(input());

    await integrations.startImport({ id: preview.id, projectId: project.id, excludedKeys: [] });
    await projects.deleteProject({ id: project.id });
    expect((await integrations.cancelImport({ id: preview.id })).status).toBe('cancelled');
    expect((await integrations.retryImport({ id: preview.id })).status).toBe('running');
    await server.app.workers.start();
    const state = await settled(preview.id);

    expect(state.status).toBe('failed');
    expect(state.errorKind).toBe('not_found');
    expect(await noteCount()).toBe(0);
  }
);

test.server.stable(
  'a cancelled preview cannot bypass import confirmation through retry',
  async ({ server, expect }) => {
    const { integrations, noteCount } = await openImports(server);
    const preview = await integrations.previewImport(input());

    expect((await integrations.cancelImport({ id: preview.id })).attempt).toBe(0);
    await expect(integrations.retryImport({ id: preview.id })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    expect((await integrations.import({ id: preview.id })).status).toBe('cancelled');
    expect(await noteCount()).toBe(0);
  }
);

test.server.stable(
  'a finish failure preserves imported items and retries without republishing documents',
  async ({ server, expect }) => {
    const { integrations, settled, noteCount, pageCount } = await openImports(server);

    server.store.db.orm.run(
      sql`CREATE TRIGGER reject_import_completion BEFORE UPDATE OF state ON integration_imports WHEN json_extract(NEW.state, '$.status') = 'completed' BEGIN SELECT RAISE(ABORT, 'injected finish failure'); END`
    );
    await server.app.workers.start();
    const preview = await integrations.previewImport(input());

    await integrations.startImport({ id: preview.id, excludedKeys: [] });
    const failed = await settled(preview.id);

    expect(failed.status).toBe('failed');
    expect(failed.items.map((item) => item.status)).toEqual(['imported', 'imported']);
    server.store.db.orm.run(sql`DROP TRIGGER reject_import_completion`);
    await integrations.retryImport({ id: preview.id });
    const retried = await settled(preview.id);

    expect(retried.status).toBe('completed');
    expect(retried.items.map((item) => item.noteId)).toEqual(
      failed.items.map((item) => item.noteId)
    );
    expect(await pageCount()).toBe(2);
    expect(await noteCount()).toBe(2);
  }
);
