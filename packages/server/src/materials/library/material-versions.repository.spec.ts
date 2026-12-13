import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import type { MaterialContentInput } from '../entities/material-content.entity.ts';
import { MaterialContentRepository } from './material-content.repository.ts';
import { MaterialExactInputsRepository } from './material-exact-inputs.repository.ts';
import { MaterialReadsRepository } from './material-reads.repository.ts';
import { MaterialVersionsRepository } from './material-versions.repository.ts';
import { MaterialWritesRepository } from './material-writes.repository.ts';

const cards = {
  kind: 'flashcards',
  cards: [{ front: 'Name a gas', back: 'Oxygen' }]
} satisfies MaterialContentInput;

test('version pages are stable and cannot resume from a different material', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [
      MaterialContentRepository,
      MaterialExactInputsRepository,
      MaterialReadsRepository,
      MaterialVersionsRepository,
      MaterialWritesRepository
    ]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const writes = module.get(MaterialWritesRepository);
    const versions = module.get(MaterialVersionsRepository);
    const { material, next, unrelated } = await database.transaction(['materials'], async (tx) => {
      const material = await writes.createMaterial(tx, {
        title: 'Gases',
        content: cards,
        publish: true
      });
      const unrelated = await writes.createMaterial(tx, {
        title: 'Unrelated',
        content: cards,
        publish: true
      });
      const next = await writes.createVersion(tx, {
        materialId: material.id,
        content: cards,
        publish: false
      });

      return { material, next, unrelated };
    });
    const scope = { materialId: material.id, limit: 1 };
    const latest = await database.read(async (tx) => versions.materialVersions(tx, scope));

    expect(latest).toMatchObject({
      items: [{ id: next.id, status: 'draft' }],
      nextCursor: next.id
    });
    expect(
      await database.read(async (tx) =>
        versions.materialVersions(tx, { ...scope, cursor: latest.nextCursor! })
      )
    ).toMatchObject({
      items: [{ id: material.version.id, status: 'published' }],
      nextCursor: null
    });
    await expect(
      database.read(async (tx) =>
        versions.materialVersions(tx, { ...scope, cursor: unrelated.version.id })
      )
    ).rejects.toThrow(expect.objectContaining({ kind: 'invalid_input' }));
  } finally {
    await module.close();
  }
});
