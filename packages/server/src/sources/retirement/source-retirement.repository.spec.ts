import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { OutboxService } from '#core/outbox/outbox.service';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../../test/testing/workflow-testing.module.ts';
import { decodeText } from '../decoders/text.decoder.ts';
import { SourcesRepository } from '../sources.repository.ts';
import { SourceRetirementRepository } from './source-retirement.repository.ts';

describe('SourceRetirementRepository', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let sources: SourcesRepository;
  let retirement: SourceRetirementRepository;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot(), WorkflowTestingModule.forRoot({ retry: false })],
      providers: [SourcesRepository, SourceRetirementRepository]
    }).compile();
    await module.init();
    database = module.get(DatabaseService);
    sources = module.get(SourcesRepository);
    retirement = module.get(SourceRetirementRepository);
  });

  afterEach(async () => {
    await module.close();
  });

  test('finds correlations for output and correction input by exact source and snapshot', async () => {
    const outbox = module.get(OutboxService);
    const captured = {
      name: 'cells.txt',
      kind: 'text',
      mime: 'text/plain',
      origin: 'attachment',
      projectId: null,
      uri: null,
      bytes: new TextEncoder().encode('Cells and tissues'),
      requestId: 'original-request'
    } as const;

    const { sourceId, documentId } = await database.transaction(['sources'], async (tx) => {
      const { id } = await sources.create(tx, captured, 1n);
      const { id: otherId } = await sources.create(
        tx,
        { ...captured, requestId: 'other-request' },
        1n
      );
      const { documentId } = await sources.publish(
        tx,
        { id, expectedRevision: 1, requestId: captured.requestId, document: decodeText(captured) },
        2n
      );
      const common = { inputVersion: 1, depth: 0, causationId: null, documentId };

      await outbox.emit(tx, {
        ...common,
        type: 'SourceIndexed',
        sourceId: id,
        projectId: null,
        eventId: 'published',
        correlationId: 'publication'
      });
      await outbox.emit(tx, {
        ...common,
        type: 'SourceCorrectionRequested',
        sourceId: id,
        eventId: 'correcting',
        correlationId: 'correction',
        ordinal: 0,
        before: 'Cells and tissues',
        after: 'Cells and organs',
        requestId: 'correcting-request'
      });
      await outbox.emit(tx, {
        ...common,
        type: 'SourceIndexed',
        sourceId: otherId,
        projectId: null,
        eventId: 'other',
        correlationId: 'unrelated'
      });

      return { sourceId: id, documentId };
    });

    expect(
      await database.read((tx) => retirement.extractionCorrelations(tx, sourceId, [documentId]))
    ).toStrictEqual({
      ids: ['publication'],
      inputIds: ['correction']
    });
    expect(
      (await database.read((tx) => retirement.retirementCorrelations(tx, sourceId))).sort()
    ).toStrictEqual(['correction', 'original-request', 'publication']);
  });
});
