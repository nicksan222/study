import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { WorkflowTestingModule } from '../../test/testing/workflow-testing.module.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { eq, workflowEvents } from '../core/database/index.ts';
import { SourceRetirementRepository } from './source-retirement.repository.ts';
import { SourceRetirementService } from './source-retirement.service.ts';
import { SourcesRepository } from './sources.repository.ts';

describe('SourceRetirementService', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let repository: SourcesRepository;
  let retirement: SourceRetirementService;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot(), WorkflowTestingModule.forRoot({ retry: false })],
      providers: [SourcesRepository, SourceRetirementRepository, SourceRetirementService]
    }).compile();
    await module.init();
    database = module.get(DatabaseService);
    repository = module.get(SourcesRepository);
    retirement = module.get(SourceRetirementService);
  });

  afterEach(async () => {
    await module.close();
  });

  test('requires a new history confirmation when the processing request changes', async () => {
    const source = database.transaction(['sources'], (tx) =>
      repository.create(
        tx,
        {
          name: 'cells.txt',
          kind: 'text',
          mime: 'text/plain',
          origin: 'attachment',
          projectId: null,
          uri: null,
          bytes: new TextEncoder().encode('Cells and tissues'),
          requestId: 'original-request'
        },
        1n
      )
    );
    const input = { sourceId: source.id, keepLatest: 1 };
    const previous = retirement.previewHistory(input);

    database.transaction(['sources'], (tx) => repository.setRequest(tx, source.id, 'new-request'));

    await expect(
      retirement.retireHistory({ ...input, token: previous.token })
    ).rejects.toMatchObject({
      kind: 'invalid_input',
      message: 'Source history preview changed'
    });

    const current = retirement.previewHistory(input);

    expect(current.token).not.toBe(previous.token);
    await expect(
      retirement.retireHistory({ ...input, token: current.token })
    ).resolves.toStrictEqual(current);
    expect(
      database.read((tx) =>
        tx.orm
          .select()
          .from(workflowEvents)
          .where(eq(workflowEvents.type, 'SourceHistoryPruned'))
          .all()
      )
    ).toStrictEqual([]);
    expect(database.read((tx) => repository.requireProcessing(tx, source.id).requestId)).toBe(
      'new-request'
    );
  });
});
