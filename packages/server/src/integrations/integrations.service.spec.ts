import { Test } from '@nestjs/testing';
import { createTestApp } from '@study/server/testing';
import type { TestApp } from '@study/server/testing';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import type { PageId } from '#api/ids';
import { DatabaseService } from '#core/database';
import { OutboxDispatcher } from '#core/outbox';
import { WorkflowControlService } from '#core/workflows';
import { NotesService } from '#notes';
import { PagesService } from '#pages';
import { ProjectsService } from '#projects';
import { SourceConversionService, SourcesService } from '#sources';

import { AiOwnersTestingModule } from '../../test/testing/ai-owners-testing.module.ts';
import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../test/testing/workflow-testing.module.ts';
import type { IntegrationImport } from './entities/integration-import.entity.ts';
import { IntegrationImportPlanningService } from './integration-import-planning.service.ts';
import { IntegrationsRepository } from './integrations.repository.ts';
import { IntegrationsService } from './integrations.service.ts';

const apps: TestApp[] = [];

const encode = (text: string) => new TextEncoder().encode(text).toBase64();

const input = (text = '# Cells\n\nSee [[DNA]].') => ({
  providerId: 'obsidian' as const,
  sourceKey: 'Biology',
  files: [
    { path: 'Cells.md', content: encode(text) },
    { path: 'DNA.md', content: encode('# DNA\n\nGenetic material.') }
  ]
});

async function open(app?: TestApp) {
  const opened = app ?? (await createTestApp());

  apps.push(opened);

  return { app: opened, integrations: opened.get(IntegrationsService) };
}

/** Starts the requested import runs and waits until every one of them has ended. */
async function settle(app: TestApp, id: IntegrationImport['id']): Promise<IntegrationImport> {
  await app.get(OutboxDispatcher).dispatch();
  const control = app.get(WorkflowControlService);
  const runs = await control.list({ workflow: 'integrations.import' });

  await Promise.allSettled(runs.map((run) => control.result(run.id)));

  return app.get(IntegrationsService).import({ id });
}

async function rows<T extends Record<string, unknown>>(app: TestApp, query: string): Promise<T[]> {
  return app.get(DatabaseService).read(async (tx) => tx.all<T>(sql.raw(query)));
}

async function count(app: TestApp, table: string): Promise<number> {
  return Number((await rows<{ n: bigint }>(app, `SELECT count(*) AS n FROM ${table}`))[0]!.n);
}

function statuses(state: IntegrationImport): string[] {
  return state.items.map((item) => item.status);
}

async function failWhen(app: TestApp, trigger: string): Promise<void> {
  await app.get(DatabaseService).transaction([], async (tx) => tx.run(sql.raw(trigger)));
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

describe('IntegrationsService', () => {
  test('a confirmed preview publishes linked notes and pages', async () => {
    const { app, integrations } = await open();

    expect(integrations.providers().map((provider) => provider.id)).toContain('obsidian');
    const preview = await app.client.integrations.previewImport(input());

    expect(preview).toMatchObject({ status: 'preview', attempt: 0 });
    expect(await count(app, 'notes')).toBe(0);
    await app.client.integrations.startImport({ id: preview.id, excludedKeys: [] });
    const result = await settle(app, preview.id);

    expect(result.status).toBe('completed');
    expect(statuses(result)).toStrictEqual(['imported', 'imported']);
    expect(await integrations.imports({ limit: 1 })).toStrictEqual([result]);
    expect(
      await rows<{ title: string }>(app, 'SELECT title FROM notes ORDER BY title')
    ).toStrictEqual([{ title: 'Cells' }, { title: 'DNA' }]);
    const [cells] = await rows<{ id: PageId }>(app, "SELECT id FROM pages WHERE title = 'Cells'");
    const page = await app.get(PagesService).get({ id: cells!.id });

    expect(JSON.stringify(page.version?.document)).toContain('"type":"link"');
    expect(await count(app, 'pages')).toBe(2);

    const bodies = await Promise.all(
      result.items.map(async (item) => app.client.notes.body({ noteId: item.noteId! }))
    );

    expect(bodies.every((body) => body.text.trim())).toBe(true);
    expect(bodies.map((body) => body.text).join('\n')).toContain('](/note/');
  });

  test('a failed publication resumes on retry into the reserved notes, keeping what was written there', async () => {
    const { app, integrations } = await open();

    await failWhen(
      app,
      'CREATE TRIGGER fail_import_page BEFORE INSERT ON pages BEGIN SELECT RAISE(ABORT, "unavailable"); END'
    );
    const preview = await integrations.previewImport(input());

    await integrations.startImport({ id: preview.id, excludedKeys: [] });
    const failed = await settle(app, preview.id);

    expect(failed).toMatchObject({ status: 'failed', errorKind: 'transient' });
    expect(failed.items.every((item) => item.noteId !== null)).toBe(true);
    const noteId = failed.items[0]!.noteId!;

    await app.client.notes.saveBody({ noteId, text: 'Mine', expectedVersionId: null });
    await failWhen(app, 'DROP TRIGGER fail_import_page');
    expect(await integrations.retryImport({ id: preview.id })).toMatchObject({
      status: 'running',
      attempt: 2
    });
    const resumed = await settle(app, preview.id);

    expect(resumed.status).toBe('completed');
    expect(resumed.items.map((item) => item.noteId)).toStrictEqual(
      failed.items.map((item) => item.noteId)
    );
    expect((await app.client.notes.body({ noteId })).text).toMatch(/^Mine\n\n\S/);
    expect(await count(app, 'notes')).toBe(2);
  });

  test('including an excluded note on a later import reports the changed link as a conflict', async () => {
    const { app, integrations } = await open();
    const first = await integrations.previewImport(input());

    await integrations.startImport({ id: first.id, excludedKeys: ['DNA.md'] });
    expect(statuses(await settle(app, first.id))).toStrictEqual(['imported', 'excluded']);
    const second = await integrations.previewImport(input());

    await integrations.startImport({ id: second.id, excludedKeys: [] });
    expect(statuses(await settle(app, second.id))).toStrictEqual(['conflict', 'imported']);
  });

  test('notes in one import share a single source for a shared attachment', async () => {
    const { app, integrations } = await open();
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
    expect((await settle(app, preview.id)).status).toBe('completed');
    expect(
      await rows<{ name: string }>(app, 'SELECT name FROM sources ORDER BY name')
    ).toStrictEqual([{ name: 'A.md' }, { name: 'B.md' }, { name: 'shared.txt' }]);
  });

  test('a start survives a restart, replays and later imports skip unchanged notes', async () => {
    const first = await open();
    const preview = await first.integrations.previewImport(input());

    await first.integrations.startImport({ id: preview.id, excludedKeys: [] });
    const { app, integrations } = await open(await first.app.reopen());

    expect(statuses(await settle(app, preview.id))).toStrictEqual(['imported', 'imported']);
    expect((await integrations.startImport({ id: preview.id, excludedKeys: [] })).status).toBe(
      'completed'
    );
    await expect(
      integrations.startImport({ id: preview.id, excludedKeys: ['DNA.md'] })
    ).rejects.toThrow(expect.objectContaining({ kind: 'invalid_input' }));
    const next = await integrations.previewImport(input('# Changed externally'));

    await integrations.startImport({ id: next.id, excludedKeys: [] });
    expect(statuses(await settle(app, next.id))).toStrictEqual(['conflict', 'unchanged']);
    expect(await count(app, 'notes')).toBe(2);
    expect(await count(app, 'pages')).toBe(2);
  });

  test('cancelling before publication creates no notes', async () => {
    const { app, integrations } = await open();
    const preview = await integrations.previewImport(input());

    await integrations.startImport({ id: preview.id, excludedKeys: ['DNA.md'] });
    const cancelled = await integrations.cancelImport({ id: preview.id });

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.items.find((item) => item.key === 'DNA.md')?.status).toBe('excluded');
    expect((await settle(app, preview.id)).status).toBe('cancelled');
    expect(await count(app, 'notes')).toBe(0);
  });

  test('an import into a deleted project fails as not found', async () => {
    const { app, integrations } = await open();
    const projects = app.get(ProjectsService);
    const project = await projects.create({ name: 'Temporary destination' });
    const preview = await integrations.previewImport(input());

    await integrations.startImport({ id: preview.id, projectId: project.id, excludedKeys: [] });
    await projects.delete(project.id);
    expect((await integrations.cancelImport({ id: preview.id })).status).toBe('cancelled');
    expect((await integrations.retryImport({ id: preview.id })).status).toBe('running');
    const state = await settle(app, preview.id);

    expect(state).toMatchObject({ status: 'failed', errorKind: 'not_found' });
    expect(await count(app, 'notes')).toBe(0);
  });

  test('a cancelled preview cannot be started through retry', async () => {
    const { app, integrations } = await open();
    const preview = await integrations.previewImport(input());

    expect((await integrations.cancelImport({ id: preview.id })).attempt).toBe(0);
    await expect(integrations.retryImport({ id: preview.id })).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect((await integrations.import({ id: preview.id })).status).toBe('cancelled');
    expect(await count(app, 'notes')).toBe(0);
  });

  test('a failed completion keeps imported items and a retry completes without republishing', async () => {
    const { app, integrations } = await open();

    await failWhen(
      app,
      `CREATE TRIGGER fail_import_completion BEFORE UPDATE OF state ON integration_imports WHEN json_extract(NEW.state, '$.status') = 'completed' BEGIN SELECT RAISE(ABORT, 'unavailable'); END`
    );
    const preview = await integrations.previewImport(input());

    await integrations.startImport({ id: preview.id, excludedKeys: [] });
    const failed = await settle(app, preview.id);

    expect(failed.status).toBe('failed');
    expect(statuses(failed)).toStrictEqual(['imported', 'imported']);
    await failWhen(app, 'DROP TRIGGER fail_import_completion');
    await integrations.retryImport({ id: preview.id });
    const retried = await settle(app, preview.id);

    expect(retried.status).toBe('completed');
    expect(retried.items.map((item) => item.noteId)).toStrictEqual(
      failed.items.map((item) => item.noteId)
    );
    expect(await count(app, 'pages')).toBe(2);
    expect(await count(app, 'notes')).toBe(2);
  });

  test('unknown imports and exclusions are rejected', async () => {
    const { integrations } = await open();
    const preview = await integrations.previewImport(input());

    await expect(
      integrations.startImport({ id: preview.id, excludedKeys: ['Missing.md'] })
    ).rejects.toThrow(expect.objectContaining({ kind: 'invalid_input' }));
    await expect(
      integrations.import({ id: crypto.randomUUID() as typeof preview.id })
    ).rejects.toThrow(expect.objectContaining({ kind: 'not_found' }));
  });
});

test('fences settlement from a cancelled attempt after a replacement attempt starts', async () => {
  const module = await Test.createTestingModule({
    imports: [
      AiOwnersTestingModule,
      DatabaseTestingModule.forRoot(),
      WorkflowTestingModule.forRoot({ worker: false })
    ],
    providers: [
      IntegrationsService,
      IntegrationsRepository,
      IntegrationImportPlanningService,
      SourceConversionService,
      { provide: NotesService, useValue: {} },
      { provide: PagesService, useValue: {} },
      { provide: SourcesService, useValue: {} }
    ]
  }).compile();

  try {
    await module.init();
    const integrations = module.get(IntegrationsService);
    const preview = await integrations.previewImport(input());
    const key = { id: preview.id };
    const first = await integrations.startImport({ ...key, excludedKeys: ['DNA.md'] });

    await integrations.cancelImport(key);

    const retry = await integrations.retryImport(key);
    const stale = await integrations.settleImport({
      ...key,
      attempt: first.attempt,
      errorKind: 'invalid_input',
      key: 'Cells.md'
    });

    expect(retry).toMatchObject({
      status: 'running',
      attempt: 2,
      errorKind: null,
      items: [
        { key: 'Cells.md', status: 'pending' },
        { key: 'DNA.md', status: 'excluded' }
      ]
    });
    expect(stale).toStrictEqual(retry);
    expect(await integrations.import(key)).toStrictEqual(retry);
  } finally {
    await module.close();
  }
});
