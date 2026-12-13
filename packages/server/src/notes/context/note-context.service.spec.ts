import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { blockIdSchema, exactExtractionSchema } from '@study/server/api';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { contentSnapshotIdSchema, sourceIdSchema } from '../../api/ids.ts';
import { PagesService } from '../../pages/pages.service.ts';
import { SourcesService } from '../../sources/sources.service.ts';
import type { NoteSelectionTarget } from '../entities/note-context.entity.ts';
import { NoteContextRepository } from './note-context.repository.ts';
import { NoteContextService } from './note-context.service.ts';

const blockId = blockIdSchema.parse('paragraph-a');

const sourceId = sourceIdSchema.parse(1n);

const snapshotId = contentSnapshotIdSchema.parse(2n);

const extraction = exactExtractionSchema.parse({
  sourceId,
  revision: 1n,
  snapshotId,
  name: 'Excerpt',
  document: {
    blocks: [
      {
        id: blockId,
        kind: 'paragraph',
        text: 'a🧬b',
        content: { type: 'paragraph', inlines: [{ type: 'text', text: 'a🧬b', marks: [] }] },
        anchor: { type: 'page', page: 1 }
      }
    ],
    meta: {
      extractor: null,
      extractorVersion: 1,
      provider: null,
      durationMs: null,
      pageCount: 1,
      refiners: [],
      waitingFor: [],
      corrected: false,
      omissions: []
    }
  }
});

const target = {
  input: { kind: 'source', sourceId, revision: 1n, snapshotId },
  scope: { kind: 'ranges', ranges: [{ blockId, start: 1, end: 3 }] }
} satisfies NoteSelectionTarget;

describe('NoteContextService', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let context: NoteContextService;

  beforeAll(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot()],
      providers: [
        NoteContextRepository,
        NoteContextService,
        { provide: PagesService, useValue: {} },
        {
          provide: SourcesService,
          useValue: {
            extractionInTransaction: async () => extraction
          } satisfies Pick<SourcesService, 'extractionInTransaction'>
        }
      ]
    }).compile();
    module.useLogger(false);
    await module.init();
    database = module.get(DatabaseService);
    context = module.get(NoteContextService);
  });

  afterAll(async () => module.close());

  test('captures an exact UTF-16 range and retains its source anchor and snapshot identity', async () => {
    const resolved = await database.read((tx) => context.resolveSelection(tx, target));

    expect(resolved).toEqual({
      ...target,
      snapshotId,
      pageId: null,
      name: 'Excerpt',
      document: undefined,
      excerpts: [
        {
          blockId,
          blockOrdinal: 0,
          start: 1,
          end: 3,
          text: '🧬',
          anchor: { type: 'page', page: 1 },
          content: undefined
        }
      ]
    });
  });

  test.each([
    ['surrogate split', [{ blockId, start: 1, end: 2 }]],
    ['overlapping identity', [...target.scope.ranges, ...target.scope.ranges]]
  ])('rejects a selected range with %s', async (_description, ranges) => {
    const resolve = (tx: Transaction) =>
      context.resolveSelection(tx, { ...target, scope: { kind: 'ranges', ranges } });

    await expect(database.read(resolve)).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
  });

  test('rejects two selection targets for an identical exact version', async () => {
    const resolve = (tx: Transaction) => context.resolveTargets(tx, [target, target]);

    await expect(database.read(resolve)).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
  });
});
