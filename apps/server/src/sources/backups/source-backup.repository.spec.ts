import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import {
  blocks,
  content_snapshots,
  document_assets,
  eq,
  source_blobs,
  source_snapshots
} from '#core/database/index';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import type { Source } from '../entities/source.entity.ts';
import { SourcesRepository } from '../sources.repository.ts';
import { createBlock, encodeBlockContent } from '../support/document.shared.ts';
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

  test('validates a managed image and rejects a missing retention root', () => {
    const id = captureImage(database, source);

    expect(validateBackup).not.toThrow();

    const validateWithoutRoot = () =>
      database.transaction(['sources'], (tx) => {
        tx.orm.delete(document_assets).where(eq(document_assets.document_id, id)).run();

        backups.validateBackup(tx);
      });

    expect(validateWithoutRoot).toThrow(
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

function captureImage(database: DatabaseService, source: Source) {
  return database.transaction(['sources'], (tx) => {
    const { id } = tx.orm
      .insert(content_snapshots)
      .values({ extractor_version: 0n, meta: '{}', created_at: 1n })
      .returning({ id: content_snapshots.id })
      .get();
    const block = createBlock({ type: 'image', sourceId: source.id, revision: 2, alt: 'Cell' });

    tx.orm
      .insert(source_snapshots)
      .values({
        source_id: source.id,
        revision: 2n,
        kind: 'image',
        mime: 'Image/PNG',
        bytes: Uint8Array.of(1)
      })
      .run();
    tx.orm
      .insert(blocks)
      .values({
        document_id: id,
        editing_id: block.id,
        ordinal: 0n,
        kind: block.kind,
        content: encodeBlockContent(block.content),
        text: block.text,
        anchor: JSON.stringify(block.anchor)
      })
      .run();

    return id;
  });
}
