import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { decodeText } from './decoders/text.decoder.ts';
import { SourcesRepository } from './sources.repository.ts';

const source = {
  name: 'cells.txt',
  kind: 'text',
  mime: 'text/plain',
  origin: 'attachment',
  projectId: null,
  uri: null,
  bytes: new TextEncoder().encode('Cells and tissues'),
  requestId: 'original-request'
} as const;

describe('SourcesRepository', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let repository: SourcesRepository;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot()],
      providers: [SourcesRepository]
    }).compile();
    await module.init();
    database = module.get(DatabaseService);
    repository = module.get(SourcesRepository);
  });

  afterEach(async () => {
    await module.close();
  });

  test('keeps processing publication idempotent and fences a superseded request', async () => {
    const { id } = await database.transaction(['sources'], (tx) =>
      repository.create(tx, source, 1n)
    );
    const document = decodeText(source);
    const input = {
      id,
      expectedRevision: 1,
      requestId: source.requestId,
      document
    };
    const first = await database.transaction(['sources'], (tx) =>
      repository.publish(tx, input, 2n)
    );
    const retry = await database.transaction(['sources'], (tx) =>
      repository.publish(tx, input, 3n)
    );

    expect(first.published).toBe(true);
    expect(retry).toStrictEqual({ documentId: first.documentId, published: false });
    expect(await database.read((tx) => repository.currentDocument(tx, id))).toStrictEqual({
      id: first.documentId,
      document
    });

    await database.transaction(['sources'], (tx) => repository.setRequest(tx, id, 'next-request'));

    const publishStale = async () =>
      database.transaction(['sources'], (tx) => repository.publish(tx, input, 4n));

    await expect(publishStale()).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect(await database.read(async (tx) => (await repository.currentDocument(tx, id))?.id)).toBe(
      first.documentId
    );
  });

  test('retrieves exact original bytes before and after a replacement', async () => {
    const { id } = await database.transaction(['sources'], (tx) =>
      repository.create(tx, source, 1n)
    );
    const replacement = new TextEncoder().encode('Revised text');

    await database.transaction(['sources'], (tx) =>
      repository.replace(tx, {
        ...source,
        id,
        bytes: replacement,
        name: 'revised.txt',
        expectedRevision: 1,
        requestId: 'replacement-request'
      })
    );

    expect(await database.read((tx) => repository.original(tx, id))).toStrictEqual(replacement);
    expect(
      await database.read(async (tx) => (await repository.snapshot(tx, id, 1))?.bytes)
    ).toStrictEqual(source.bytes);
    expect(
      await database.read(async (tx) => (await repository.snapshot(tx, id, 2))?.bytes)
    ).toStrictEqual(replacement);
    expect(await database.read((tx) => repository.snapshot(tx, id, 3))).toBeNull();
  });
});
