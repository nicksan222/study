import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { DatabaseService } from '#core/database/database.service';
import { notes, project_notes } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { ProjectsRepository } from './projects.repository.ts';

test('adding or removing a note affects only the matching project membership', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()],
    providers: [ProjectsRepository]
  }).compile();

  onTestFinished(() => module.close());
  await module.init();

  const database = module.get(DatabaseService);
  const repository = module.get(ProjectsRepository);
  const [target, ...unrelated] = await database.transaction([], async (tx) => {
    const first = await repository.create(tx, 'Physics', 1n);
    const second = await repository.create(tx, 'Chemistry', 1n);
    const [measurement, elements] = await tx.orm
      .insert(notes)
      .values([
        { title: 'Measurement', title_source: 'user', created_at: 1n, updated_at: 1n },
        { title: 'Elements', title_source: 'user', created_at: 1n, updated_at: 1n }
      ])
      .returning({ id: notes.id })
      .all();

    return [
      { projectId: first.id, noteId: measurement!.id },
      { projectId: first.id, noteId: elements!.id },
      { projectId: second.id, noteId: measurement!.id }
    ] as const;
  });

  await database.transaction([], async (tx) => {
    for (const membership of [target, target, ...unrelated])
      await repository.addNote(tx, membership);
  });
  expect(await database.read((tx) => tx.orm.select().from(project_notes).all())).toHaveLength(3);

  await database.transaction([], (tx) => repository.removeNote(tx, target));
  const remaining = await database.read((tx) => tx.orm.select().from(project_notes).all());

  expect(remaining).toHaveLength(2);
  expect(remaining).toEqual(
    expect.arrayContaining(
      unrelated.map(({ projectId, noteId }) => ({ project_id: projectId, note_id: noteId }))
    )
  );
  expect(await database.read((tx) => repository.noteExists(tx, target.noteId))).toBe(true);
});
