import { Test } from '@nestjs/testing';
import { WorkflowClient, WorkflowsModule } from '@nestjs/workflows';
import { expect, test } from 'vite-plus/test';

import { StudyError } from '../../api/errors.ts';
import { integrationImportIdSchema } from '../entities/integration-import.entity.ts';
import type { IntegrationImport } from '../entities/integration-import.entity.ts';
import { IntegrationsService } from '../integrations.service.ts';
import type { ImportItemPublication, ImportSettlement } from '../integrations.service.types.ts';
import { IntegrationImportWorkflow } from './integration-import.workflow.ts';

test('settles the failed item and preserves completed and unattempted items', async () => {
  const id = integrationImportIdSchema.parse(crypto.randomUUID());
  let state: IntegrationImport = {
    id,
    providerId: 'obsidian',
    sourceKey: 'Study',
    projectId: null,
    status: 'running',
    attempt: 1,
    errorKind: null,
    warnings: [],
    items: ['Cells.md', 'DNA.md', 'Tissues.md'].map((key) => ({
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
            if (key === 'DNA.md') throw new StudyError('invalid_input', 'Cannot decode DNA.md');

            state = { ...state, items: updateItem(key, { status: 'imported' }) };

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
    const workflows = module.get(WorkflowClient);

    await expect(
      workflows.startAndWait(IntegrationImportWorkflow, {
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
    ).rejects.toMatchObject({
      status: 'failed',
      cause: { message: 'Integration import failed' }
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
  } finally {
    await module.close();
  }
});
