import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import type { Source } from '@study/contracts';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { DatabaseService } from '../../core/database/database.service.ts';
import { eq, source_blobs, source_snapshots } from '../../core/database/index.ts';
import { SourcesRepository } from '../sources.repository.ts';
import { SourceBackupRepository } from './source-backup.repository.ts';

describe('SourceBackupRepository', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let backups: SourceBackupRepository;

  let source: Source;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot()],
      providers: [SourcesRepository, SourceBackupRepository]
    }).compile();
    await module.init();
    database = module.get(DatabaseService);
    backups = module.get(SourceBackupRepository);
    source = captureSource(database, module.get(SourcesRepository));
  });

  afterAll(async () => {
    await module.close();
  });

  const validateBackup = () => database.read((tx) => backups.validateBackup(tx));

  test('accepts a source whose original bytes and current revision agree', () => {
    expect(validateBackup).not.toThrow();
  });

  test.each([
    { problem: 'an altered original with the same size', table: source_blobs },
    { problem: 'current revision drift with an intact original', table: source_snapshots }
  ])('detects $problem', ({ table }) => {
    const validateCorruption = () =>
      database.transaction(['sources'], (tx) => {
        tx.orm
          .update(table)
          .set({ bytes: Uint8Array.of(4, 5, 6) })
          .where(eq(table.source_id, source.id))
          .run();

        backups.validateBackup(tx);
      });

    expect(validateCorruption).toThrow(
      expect.objectContaining({ kind: 'invalid_input', message: 'Backup assets are incomplete' })
    );
  });
});

function captureSource(database: DatabaseService, repository: SourcesRepository) {
  return database.transaction(['sources'], (tx) =>
    repository.create(
      tx,
      {
        name: 'cells.txt',
        kind: 'text',
        mime: 'text/plain',
        origin: 'attachment',
        projectId: null,
        uri: null,
        bytes: Uint8Array.of(1, 2, 3),
        requestId: 'fixture-request'
      },
      1n
    )
  );
}
