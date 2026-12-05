import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { DatabaseService } from '../core/database/database.service.ts';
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

  test('keeps processing publication idempotent and fences a superseded request', () => {
    const { id } = database.transaction(['sources'], (tx) => repository.create(tx, source, 1n));
    const document = decodeText(source);
    const input = {
      id,
      expectedRevision: 1,
      requestId: source.requestId,
      document
    };
    const first = database.transaction(['sources'], (tx) => repository.publish(tx, input, 2n));
    const retry = database.transaction(['sources'], (tx) => repository.publish(tx, input, 3n));

    expect(first.published).toBe(true);
    expect(retry).toStrictEqual({ documentId: first.documentId, published: false });
    expect(database.read((tx) => repository.currentDocument(tx, id))).toStrictEqual({
      id: first.documentId,
      document
    });

    database.transaction(['sources'], (tx) => repository.setRequest(tx, id, 'next-request'));

    const publishStale = () =>
      database.transaction(['sources'], (tx) => repository.publish(tx, input, 4n));

    expect(publishStale).toThrow(expect.objectContaining({ kind: 'invalid_input' }));
    expect(database.read((tx) => repository.currentDocument(tx, id)?.id)).toBe(first.documentId);
  });

  test('retrieves exact original bytes before and after a replacement', () => {
    const { id } = database.transaction(['sources'], (tx) => repository.create(tx, source, 1n));
    const replacement = new TextEncoder().encode('Revised text');

    database.transaction(['sources'], (tx) =>
      repository.replace(tx, {
        ...source,
        id,
        bytes: replacement,
        name: 'revised.txt',
        expectedRevision: 1,
        requestId: 'replacement-request'
      })
    );

    expect(database.read((tx) => repository.original(tx, id))).toStrictEqual(replacement);
    expect(database.read((tx) => repository.snapshot(tx, id, 1)?.bytes)).toStrictEqual(
      source.bytes
    );
    expect(database.read((tx) => repository.snapshot(tx, id, 2)?.bytes)).toStrictEqual(replacement);
    expect(database.read((tx) => repository.snapshot(tx, id, 3))).toBeNull();
  });
});
