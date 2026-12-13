import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { notes, recording_chunks } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { RecordingsRepository } from './recordings.repository.ts';

async function seedNote(tx: Transaction, title: string) {
  return (
    await tx.orm
      .insert(notes)
      .values({ title, title_source: 'user', created_at: 1n, updated_at: 1n })
      .returning({ id: notes.id })
      .get()
  ).id;
}

describe('RecordingsRepository', () => {
  let module: TestingModule;
  let database: DatabaseService;
  let recordings: RecordingsRepository;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot()],
      providers: [RecordingsRepository]
    }).compile();
    module.useLogger(false);
    await module.init();
    database = module.get(DatabaseService);
    recordings = module.get(RecordingsRepository);
  });

  afterEach(async () => module.close());

  test('orders chunks by ordinal even when inserted out of order', async () => {
    const first = Uint8Array.of(0, 128, 0, 0);
    const second = Uint8Array.of(255, 127);
    const { noteId, id } = await database.transaction(['notes', 'recordings'], async (tx) => {
      const noteId = await seedNote(tx, 'Lecture');
      const id = await recordings.create(tx, noteId, 7n);

      await tx.orm
        .insert(recording_chunks)
        .values([
          { recording_id: id, ordinal: 1n, pcm: second },
          { recording_id: id, ordinal: 0n, pcm: first }
        ])
        .run();

      return { noteId, id };
    });

    expect(await database.read((tx) => recordings.chunks(tx, id))).toStrictEqual([first, second]);
    expect(await database.read((tx) => recordings.view(tx, id))).toMatchObject({
      id,
      noteId,
      startedAt: 7n,
      samples: 3n
    });
  });

  test('copies audio to an independent sealed recording that survives removal of the original', async () => {
    const pcm = Uint8Array.of(0, 128);
    const { original, copy, target } = await database.transaction(
      ['notes', 'recordings'],
      async (tx) => {
        const source = await seedNote(tx, 'Lecture');
        const target = await seedNote(tx, 'Merged');
        const original = await recordings.create(tx, source, 7n);

        await recordings.appendChunk(tx, original, pcm, 10n);
        const row = (await recordings.row(tx, original))!;
        const copy = await recordings.copy(tx, row, target);

        await recordings.delete(tx, original);

        return { original, copy, target };
      }
    );

    expect(await database.read((tx) => recordings.view(tx, original))).toBeUndefined();
    expect(await database.read((tx) => recordings.row(tx, copy))).toMatchObject({
      note_id: target,
      sealed_at: 10n
    });
    expect(await database.read((tx) => recordings.chunks(tx, copy))).toStrictEqual([pcm]);
    expect(await database.read((tx) => recordings.listOpen(tx, { limit: 10 }))).toStrictEqual({
      items: [],
      next: null
    });
  });
});
