import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { integrationImportIdSchema } from './entities/integration-import.entity.ts';
import type { IntegrationImport } from './entities/integration-import.entity.ts';
import type { IntegrationPlan } from './entities/integration-plan.entity.ts';
import { IntegrationsRepository } from './integrations.repository.ts';

function preview(sourceKey: string, createdAtMs = 1): IntegrationImport {
  return {
    id: integrationImportIdSchema.parse(crypto.randomUUID()),
    providerId: 'obsidian',
    sourceKey,
    status: 'preview',
    projectId: null,
    attempt: 0,
    warnings: [],
    errorKind: null,
    createdAtMs,
    items: [{ key: 'Cells.md', title: sourceKey, status: 'pending', noteId: null, errorKind: null }]
  };
}

function plan(text: string): IntegrationPlan {
  return {
    notes: [
      {
        key: 'Cells.md',
        title: text,
        text,
        metadata: null,
        attachments: ['diagram.txt'],
        links: []
      }
    ],
    files: [
      { path: 'Cells.md', content: new TextEncoder().encode(text).toBase64() },
      { path: 'diagram.txt', content: 'YQ==' },
      { path: 'unreferenced.txt', content: 'Yg==' }
    ],
    warnings: []
  };
}

test('retains a staged note’s exact files and isolates repeated previews with the same paths', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [IntegrationsRepository]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const imports = module.get(IntegrationsRepository);
    const first = preview('First');
    const second = preview('Second', 2);
    const firstPlan = plan('First');

    await database.transaction(['integrations'], async (tx) => {
      await imports.stage(tx, {
        state: first,
        plan: firstPlan,
        fingerprints: { 'Cells.md': 'first' }
      });
      await imports.stage(tx, {
        state: second,
        plan: plan('Second'),
        fingerprints: { 'Cells.md': 'second' }
      });
    });

    expect(await database.read((tx) => imports.states(tx, 1))).toStrictEqual([second]);
    expect(await database.read((tx) => imports.content(tx, first.id, 'Cells.md'))).toStrictEqual({
      note: firstPlan.notes[0],
      fingerprint: 'first',
      files: firstPlan.files.slice(0, 2).map((file) => ({ ...file, sourceId: null }))
    });
    expect(
      await database.read((tx) => imports.content(tx, first.id, 'No note.md'))
    ).toBeUndefined();
  } finally {
    await module.close();
  }
});

test('updates a receipt fingerprint while keeping the original import identity', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [IntegrationsRepository]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const imports = module.get(IntegrationsRepository);
    const first = preview('First');
    const second = preview('Second', 2);
    const identity = 'provider-item-identity';
    const destination = { noteId: null, pageId: null };

    await database.transaction(['integrations'], async (tx) => {
      await imports.stage(tx, {
        state: first,
        plan: plan('First'),
        fingerprints: { 'Cells.md': 'first' }
      });
      await imports.stage(tx, {
        state: second,
        plan: plan('Second'),
        fingerprints: { 'Cells.md': 'second' }
      });
      await imports.retainReceipt(tx, {
        ...destination,
        identity,
        importId: first.id,
        fingerprint: 'first'
      });
      await imports.retainReceipt(tx, {
        ...destination,
        identity,
        importId: second.id,
        fingerprint: 'replacement'
      });
    });

    expect(await database.read((tx) => imports.receipt(tx, identity))).toStrictEqual({
      ...destination,
      identity,
      importId: first.id,
      fingerprint: 'replacement'
    });
  } finally {
    await module.close();
  }
});
