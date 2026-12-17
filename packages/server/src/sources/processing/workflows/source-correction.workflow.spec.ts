import { Test } from '@nestjs/testing';
import { WorkflowClient } from '@nestjs/workflows';
import { eq } from 'drizzle-orm';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { workflowEvents } from '#core/database/index';
import { OutboxDispatcher } from '#core/outbox/outbox-dispatcher.service';
import { OutboxService } from '#core/outbox/outbox.service';

import { DatabaseTestingModule } from '../../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../../test/testing/workflow-testing.module.ts';
import type { SourcePublicationRequested } from '../../../api/events.ts';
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
  const source = await sources.create({ name: 'cells.txt', bytes, projectId: null });
  const requested = await database.read(
    async (tx) =>
      (await tx
        .select()
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'SourceProcessingRequested'))
        .get())!
  );
  const event = module.get(OutboxService).decode(requested.payload) as SourcePublicationRequested;

  const original = decodeText({ bytes, kind: 'text', mime: 'text/plain' });
  const documentId = await sources.publishSourceDocument({ event, document: original });

  const input = {
    id: source.id,
    documentId,
    ordinal: 0,
    before: 'Cells and tisssues',
    after: 'Cells and tissues'
  };
  const invalid = expect.objectContaining({ kind: 'invalid_input' });

  await expect(sources.correctBlock({ ...input, before: 'Other' })).rejects.toThrow(invalid);
  await sources.correctBlock(input);
  await expect(sources.correctBlock(input)).rejects.toThrow(invalid);

  const correction = await database.read(
    async (tx) =>
      (await tx
        .select()
        .from(workflowEvents)
        .where(eq(workflowEvents.type, 'SourceCorrectionRequested'))
        .get())!
  );
  const result = await workflows.startAndWait(SourceCorrectionWorkflow, {
    event: JSON.parse(correction.payload)
  });
  const current = (await sources.currentExtraction({ id: source.id }))!;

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
    (await sources.extraction({ sourceId: source.id, snapshotId: documentId, revision: 1n }))
      .document
  ).toStrictEqual(original);
  await expect(sources.correctBlock(input)).rejects.toThrow(invalid);
});
