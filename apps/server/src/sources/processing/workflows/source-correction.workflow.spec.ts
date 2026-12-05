import { Test } from '@nestjs/testing';
import { WorkflowClient } from '@nestjs/workflows';
import type { SourcePublicationRequested } from '@study/contracts';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../../test/testing/workflow-testing.module.ts';
import { DatabaseService } from '../../../core/database/database.service.ts';
import { eq, workflowEvents } from '../../../core/database/index.ts';
import { OutboxDispatcher } from '../../../core/outbox/outbox-dispatcher.service.ts';
import { OutboxService } from '../../../core/outbox/outbox.service.ts';
import { decodeText } from '../../decoders/text.decoder.ts';
import { SourcesRepository } from '../../sources.repository.ts';
import { SourcesService } from '../../sources.service.ts';
import { SourcePublicationService } from '../source-publication.service.ts';
import { SourceCorrectionWorkflow } from './source-correction.workflow.ts';

test('rejects stale corrections and preserves the original extraction when correcting one block', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(), WorkflowTestingModule.forRoot({ retry: false })],
    providers: [
      SourceCorrectionWorkflow,
      SourcePublicationService,
      SourcesService,
      SourcesRepository
    ]
  })
    .overrideProvider(OutboxDispatcher)
    .useValue({})
    .compile();

  onTestFinished(() => module.close());
  await module.init();
  const database = module.get(DatabaseService);
  const sources = module.get(SourcesService);
  const workflows = module.get(WorkflowClient);
  const bytes = new TextEncoder().encode('Cells and tisssues\n\nCell membranes');
  const source = sources.create({ name: 'cells.txt', bytes, projectId: null });
  const requested = database.read((tx) =>
    tx.orm
      .select()
      .from(workflowEvents)
      .where(eq(workflowEvents.type, 'SourceProcessingRequested'))
      .get()!
  );
  const event = module.get(OutboxService).decode(requested.payload) as SourcePublicationRequested;

  const original = decodeText({ bytes, kind: 'text', mime: 'text/plain' });
  const documentId = sources.publishSourceDocument({ event, document: original });

  const input = {
    id: source.id,
    documentId,
    ordinal: 0,
    before: 'Cells and tisssues',
    after: 'Cells and tissues'
  };
  const invalid = expect.objectContaining({ kind: 'invalid_input' });

  expect(() => sources.correctBlock({ ...input, before: 'Other' })).toThrow(invalid);
  sources.correctBlock(input);
  expect(() => sources.correctBlock(input)).toThrow(invalid);

  const correction = database.read((tx) =>
    tx.orm
      .select()
      .from(workflowEvents)
      .where(eq(workflowEvents.type, 'SourceCorrectionRequested'))
      .get()!
  );
  const result = await workflows.startAndWait(SourceCorrectionWorkflow, {
    event: JSON.parse(correction.payload)
  });
  const current = sources.currentExtraction({ id: source.id })!;

  expect(result).toBe(String(current.snapshotId));
  expect(current.snapshotId).not.toBe(documentId);
  expect(current.document.meta).toMatchObject({
    corrected: true,
    omissions: ['formatting', 'structure']
  });
  expect(current.document.blocks[0]).toMatchObject({
    text: 'Cells and tissues',
    anchor: original.blocks[0]!.anchor
  });
  expect(current.document.blocks[1]).toStrictEqual(original.blocks[1]);
  expect(
    sources.extraction({ sourceId: source.id, snapshotId: documentId, revision: 1n }).document
  ).toStrictEqual(original);
  expect(() => sources.correctBlock(input)).toThrow(invalid);
});
