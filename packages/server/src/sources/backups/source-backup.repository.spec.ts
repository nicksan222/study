import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import {
  blocks,
  content_snapshots,
  document_assets,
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
    source = await captureSource(database, module.get(SourcesRepository));
  });

  afterAll(async () => {
    await module.close();
  });

  const validateBackup = async () => database.read((tx) => backups.validateBackup(tx));

  test('accepts a source whose original bytes and current revision agree', async () => {
    await expect(validateBackup()).resolves.toBeUndefined();
  });

  test.each([
    { problem: 'an altered original with the same size', table: source_blobs },
    { problem: 'current revision drift with an intact original', table: source_snapshots }
  ])('detects $problem', async ({ table }) => {
    const validateCorruption = async () =>
      database.transaction(['sources'], async (tx) => {
        await tx
          .update(table)
          .set({ bytes: Uint8Array.of(4, 5, 6) })
          .where(eq(table.source_id, source.id))
          .run();

        await backups.validateBackup(tx);
      });

    await expect(validateCorruption()).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input', message: 'Backup assets are incomplete' })
    );
  });

  test('validates a managed image and rejects a missing retention root', async () => {
    const id = await captureImage(database, source);

    await expect(validateBackup()).resolves.toBeUndefined();

    const validateWithoutRoot = async () =>
      database.transaction(['sources'], async (tx) => {
        await tx.delete(document_assets).where(eq(document_assets.document_id, id)).run();

        await backups.validateBackup(tx);
      });

    await expect(validateWithoutRoot()).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input', message: 'Backup assets are incomplete' })
    );
  });
});

async function captureSource(database: DatabaseService, repository: SourcesRepository) {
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

async function captureImage(database: DatabaseService, source: Source) {
  return database.transaction(['sources'], async (tx) => {
    const { id } = await tx
      .insert(content_snapshots)
      .values({ extractor_version: 0n, meta: '{}', created_at: 1n })
      .returning({ id: content_snapshots.id })
      .get();
    const block = createBlock({ type: 'image', sourceId: source.id, revision: 2, alt: 'Cell' });

    await tx
      .insert(source_snapshots)
      .values({
        source_id: source.id,
        revision: 2n,
        kind: 'image',
        mime: 'Image/PNG',
        bytes: Uint8Array.of(1)
      })
      .run();
    await tx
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
