import { Test } from '@nestjs/testing';
import { expect, test } from 'vite-plus/test';

import { STUDY_OPTIONS, studyOptions } from '#core/config';
import type { StudyOptions } from '#core/config';

import { removeDatabase, temporaryDatabase } from '../../../test/testing/database-files.ts';
import { DatabaseTestingModule } from '../../../test/testing/database-testing.module.ts';
import { SqliteStrategy } from './bun/sqlite.strategy.ts';
import { ChangeFeedService } from './change-feed.service.ts';
import { DatabaseService } from './database.service.ts';
import type { ChangeHint } from './database.types.ts';
import { projects } from './schema.ts';
import { DatabaseStrategy } from './strategies/database.strategy.ts';

test('advances revisions and publishes hints only for committed changes', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();

  try {
    await module.init();
    const database = module.get(DatabaseService);
    const observed: ChangeHint[] = [];
    const before = await database.revisions();

    module.get(ChangeFeedService).subscribe((change) => observed.push(change));

    await expect(
      database.transaction(['projects'], async (tx) => {
        await tx
          .insert(projects)
          .values({ name: 'Rolled back', created_at: 1n, updated_at: 1n })
          .run();

        throw new Error('Rollback');
      })
    ).rejects.toThrow('Rollback');
    expect(await database.revisions()).toEqual(before);
    expect(observed).toEqual([]);

    await database.transaction(['projects'], (tx) =>
      tx.insert(projects).values({ name: 'Kept', created_at: 1n, updated_at: 1n }).run()
    );

    expect((await database.revisions()).scopes.projects).toBe((before.scopes.projects ?? 0n) + 1n);
    expect(observed).toEqual([['projects']]);
  } finally {
    await module.close();
  }
});

test('the library closes on shutdown', async () => {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot()]
  }).compile();

  await module.init();
  const database = module.get(DatabaseService);

  expect(await database.read((tx) => tx.select().from(projects).all())).toEqual([]);
  await module.close();

  await expect(database.read(() => true)).rejects.toThrow('unavailable');
});

test('a library that fails after opening is closed and its lease released', async () => {
  let closed = false;

  /** A local library whose every transaction fails. */
  const broken: DatabaseStrategy = {
    async open(path) {
      const handle = await new SqliteStrategy().open(path);

      return {
        ...handle,
        orm: Object.assign(Object.create(handle.orm) as typeof handle.orm, {
          transaction: () => Promise.reject(new Error('Broken'))
        }),
        close: async () => {
          await handle.close();
          closed = true;
        }
      };
    }
  };

  const options = DatabaseTestingModule.forRoot();
  const failing = await Test.createTestingModule({ imports: [options] })
    .overrideProvider(DatabaseStrategy)
    .useValue(broken)
    .compile();

  await expect(failing.init()).rejects.toThrow('Broken');
  expect(closed).toBe(true);

  const next = await Test.createTestingModule({ imports: [options] }).compile();

  try {
    await next.init();
    expect(await next.get(DatabaseService).read(() => true)).toBe(true);
  } finally {
    await next.close();
  }
});

/** The project names in the library at `databasePath` after starting and stopping it once. */
async function projectNames(
  databasePath: string,
  sampleLibrary?: StudyOptions['sampleLibrary']
): Promise<string[]> {
  const module = await Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(databasePath)]
  })
    .overrideProvider(STUDY_OPTIONS)
    .useValue(studyOptions({ databasePath, sampleLibrary }))
    .compile();

  try {
    await module.init();

    const rows = await module
      .get(DatabaseService)
      .read((tx) => tx.select({ name: projects.name }).from(projects).all());

    return rows.map(({ name }) => name);
  } finally {
    await module.close();
  }
}

const insertProject = (name: string) =>
  `INSERT INTO projects (name, created_at, updated_at) VALUES ('${name}', 1, 1)`;

test('sample content fills a library on its first start only', async () => {
  const path = temporaryDatabase();

  try {
    expect(await projectNames(path, async () => [insertProject('Sample')])).toEqual(['Sample']);
    expect(await projectNames(path, async () => [insertProject('Again')])).toEqual(['Sample']);
  } finally {
    await removeDatabase(path);
  }
});

test('sample content never enters a library that started without it', async () => {
  const path = temporaryDatabase();

  try {
    expect(await projectNames(path)).toEqual([]);
    expect(await projectNames(path, async () => [insertProject('Sample')])).toEqual([]);
  } finally {
    await removeDatabase(path);
  }
});

test('sample content that fails part way leaves nothing and is retried on the next start', async () => {
  const path = temporaryDatabase();

  try {
    await expect(
      projectNames(path, async () => [insertProject('Partial'), 'INSERT INTO missing VALUES (1)'])
    ).rejects.toThrow();
    expect(await projectNames(path, async () => [insertProject('Sample')])).toEqual(['Sample']);
  } finally {
    await removeDatabase(path);
  }
});
