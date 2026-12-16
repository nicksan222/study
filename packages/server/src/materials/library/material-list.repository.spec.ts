import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { projects } from '#core/database/index';

import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import type { MaterialContentInput } from '../entities/material-content.entity.ts';
import { MaterialContentRepository } from './material-content.repository.ts';
import { MaterialExactInputsRepository } from './material-exact-inputs.repository.ts';
import { MaterialListRepository } from './material-list.repository.ts';
import { MaterialReadsRepository } from './material-reads.repository.ts';
import { MaterialWritesRepository } from './material-writes.repository.ts';

const cards = {
  kind: 'flashcards',
  cards: [{ front: 'What carries energy?', back: 'ATP' }]
} satisfies MaterialContentInput;

test('material counts and cursors use project and archive scope', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [
      MaterialContentRepository,
      MaterialExactInputsRepository,
      MaterialListRepository,
      MaterialReadsRepository,
      MaterialWritesRepository
    ]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const reads = module.get(MaterialListRepository);
    const writes = module.get(MaterialWritesRepository);
    const ids = await database.transaction(['projects', 'materials'], async (tx) => {
      const { id: projectId } = (await tx.orm
        .insert(projects)
        .values({ name: 'Cell biology', created_at: 0n, updated_at: 0n })
        .returning()
        .get())!;
      const earlier = (
        await writes.createMaterial(tx, { projectId, title: 'Earlier', content: cards })
      ).id;
      const newer = (await writes.createMaterial(tx, { projectId, title: 'Newer', content: cards }))
        .id;
      const archive = (
        await writes.createMaterial(tx, { projectId, title: 'Archive', content: cards })
      ).id;
      const other = (await writes.createMaterial(tx, { title: 'Outside project', content: cards }))
        .id;

      await writes.setArchived(tx, archive, true);

      return { projectId, earlier, newer, archive, other };
    });
    const scope = { projectId: ids.projectId, archived: false };
    const archived = { ...scope, archived: true };
    const page = await database.read(async (tx) => reads.list(tx, { ...scope, limit: 1 }));

    expect(await database.read(async (tx) => reads.count(tx, scope))).toBe(2n);
    expect(page).toMatchObject({
      items: [{ id: ids.newer, version: { material_id: ids.newer } }],
      nextCursor: ids.newer
    });
    expect(
      await database.read(async (tx) =>
        reads.list(tx, { ...scope, limit: 1, cursor: page.nextCursor! })
      )
    ).toMatchObject({ items: [{ id: ids.earlier }], nextCursor: null });
    expect(await database.read(async (tx) => reads.count(tx, archived))).toBe(1n);
    expect(
      await database.read(async (tx) => reads.list(tx, { ...archived, limit: 1 }))
    ).toMatchObject({
      items: [{ id: ids.archive }],
      nextCursor: null
    });
    await expect(
      database.read(async (tx) => reads.list(tx, { ...scope, limit: 1, cursor: ids.other }))
    ).rejects.toThrow(expect.objectContaining({ kind: 'invalid_input' }));
  } finally {
    await module.close();
  }
});
