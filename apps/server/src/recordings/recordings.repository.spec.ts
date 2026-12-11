import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { notes, recording_chunks } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { RecordingsRepository } from './recordings.repository.ts';

function seedNote(tx: Transaction, title: string) {
  return tx.orm
    .insert(notes)
    .values({ title, title_source: 'user', created_at: 1n, updated_at: 1n })
    .returning({ id: notes.id })
    .get().id;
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

  test('orders chunks by ordinal even when inserted out of order', () => {
    const first = Uint8Array.of(0, 128, 0, 0);
    const second = Uint8Array.of(255, 127);
    const { noteId, id } = database.transaction(['notes', 'recordings'], (tx) => {
      const noteId = seedNote(tx, 'Lecture');
      const id = recordings.create(tx, noteId, 7n);

      tx.orm
        .insert(recording_chunks)
        .values([
          { recording_id: id, ordinal: 1n, pcm: second },
          { recording_id: id, ordinal: 0n, pcm: first }
        ])
        .run();

      return { noteId, id };
    });

    expect(database.read((tx) => recordings.chunks(tx, id))).toStrictEqual([first, second]);
    expect(database.read((tx) => recordings.view(tx, id))).toMatchObject({
      id,
      noteId,
      startedAt: 7n,
      samples: 3n
    });
  });

  test('copies audio to an independent sealed recording that survives removal of the original', () => {
    const pcm = Uint8Array.of(0, 128);
    const { original, copy, target } = database.transaction(['notes', 'recordings'], (tx) => {
      const source = seedNote(tx, 'Lecture');
      const target = seedNote(tx, 'Merged');
      const original = recordings.create(tx, source, 7n);

      recordings.appendChunk(tx, original, pcm, 10n);
      const row = recordings.row(tx, original)!;
      const copy = recordings.copy(tx, row, target);

      recordings.delete(tx, original);

      return { original, copy, target };
    });

    expect(database.read((tx) => recordings.view(tx, original))).toBeUndefined();
    expect(database.read((tx) => recordings.row(tx, copy))).toMatchObject({
      note_id: target,
      sealed_at: 10n
    });
    expect(database.read((tx) => recordings.chunks(tx, copy))).toStrictEqual([pcm]);
    expect(database.read((tx) => recordings.listOpen(tx, { limit: 10 }))).toStrictEqual({
      items: [],
      next: null
    });
  });
});
