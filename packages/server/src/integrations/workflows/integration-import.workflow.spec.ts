import { Test } from '@nestjs/testing';
import { WorkflowClient, WorkflowsModule } from '@nestjs/workflows';
import { expect, test } from 'vite-plus/test';

import { StudyError } from '#api/errors';
import { noteIdSchema } from '#api/ids';

import { integrationImportIdSchema } from '../entities/integration-import.entity.ts';
import type { IntegrationImport } from '../entities/integration-import.entity.ts';
import { IntegrationsService } from '../integrations.service.ts';
import type { ImportItemPublication, ImportSettlement } from '../integrations.service.types.ts';
import { IntegrationImportWorkflow } from './integration-import.workflow.ts';

/** Runs the workflow over a service that keeps the import in memory and cannot decode `undecodable`. */
async function runImport(keys: readonly string[], undecodable?: string) {
  const id = integrationImportIdSchema.parse(crypto.randomUUID());
  let state: IntegrationImport = {
    id,
    providerId: 'obsidian',
    sourceKey: 'Study',
    projectId: null,
    status: 'running',
    attempt: 1,
    errorKind: null,
    createdAtMs: 1,
    warnings: [],
    items: keys.map((key) => ({
      key,
      title: key,
      status: 'pending',
      errorKind: null,
      noteId: null
    }))
  };

  function updateItem(
    key: string | undefined,
    fields: Partial<IntegrationImport['items'][number]>
  ) {
    return state.items.map((item) => (item.key === key ? { ...item, ...fields } : item));
  }

  const module = await Test.createTestingModule({
    imports: [WorkflowsModule.forRoot({ retry: false, allowInMemoryStorage: true })],
    providers: [
      IntegrationImportWorkflow,
      {
        provide: IntegrationsService,
        useValue: {
          reserveImport: () => state,
          publishImportItem: ({ key }: ImportItemPublication) => {
            if (key === undecodable) throw new StudyError('invalid_input', `Cannot decode ${key}`);

            const noteId = noteIdSchema.parse(1n);

            state = { ...state, items: updateItem(key, { status: 'imported', noteId }) };

            return state;
          },
          settleImport: ({ key, errorKind }: ImportSettlement) => {
            state = {
              ...state,
              status: errorKind ? 'failed' : 'completed',
              errorKind,
              items: updateItem(key, { status: 'failed', errorKind })
            };

            return state;
          },
          import: () => state
        }
      }
    ]
  }).compile();

  try {
    await module.init();
    const [outcome] = await Promise.allSettled([
      module.get(WorkflowClient).startAndWait(IntegrationImportWorkflow, {
        event: {
          type: 'IntegrationImportRequested',
          importId: id,
          attempt: 1,
          inputVersion: 1,
          depth: 0,
          eventId: 'import-request',
          causationId: null,
          correlationId: id
        }
      })
    ]);

    return { outcome, state };
  } finally {
    await module.close();
  }
}

test('settles the failed item and preserves completed and unattempted items', async () => {
  const { outcome, state } = await runImport(['Cells.md', 'DNA.md', 'Tissues.md'], 'DNA.md');

  expect(outcome).toMatchObject({
    status: 'rejected',
    reason: { status: 'failed', cause: { message: 'Integration import failed' } }
  });
  expect(state).toMatchObject({
    status: 'failed',
    errorKind: 'invalid_input',
    items: [
      { key: 'Cells.md', status: 'imported', errorKind: null },
      { key: 'DNA.md', status: 'failed', errorKind: 'invalid_input' },
      { key: 'Tissues.md', status: 'pending', errorKind: null }
    ]
  });
});

test('completes an import too large to journal its remaining notes at every step', async () => {
  const folder = 'Lectures/'.repeat(20);
  const { outcome, state } = await runImport(
    Array.from({ length: 400 }, (_, index) => `${folder}${index}.md`)
  );

  expect(outcome).toMatchObject({ status: 'fulfilled' });
  expect(state.status).toBe('completed');
  expect(state.items.every((item) => item.status === 'imported')).toBe(true);
});

test('lets the server answer other requests between notes', async () => {
  let answered = 0;
  const requests = setInterval(() => {
    answered += 1;
  }, 0);

  try {
    await runImport(Array.from({ length: 50 }, (_, index) => `${index}.md`));
  } finally {
    clearInterval(requests);
  }

  expect(answered).toBeGreaterThan(25);
});
