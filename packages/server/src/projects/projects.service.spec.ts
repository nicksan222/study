import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, describe, expect, test } from 'vite-plus/test';

import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import { sql } from '#core/database/index';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { temporaryTestDirectory } from '../../test/testing/support/resources.ts';
import { noteIdSchema, projectIdSchema } from '../api/ids.ts';
import type { ProjectIcon } from './entities/project.entity.ts';
import { ProjectsModule } from './projects.module.ts';
import { ProjectsService } from './projects.service.ts';

const modules = new Set<TestingModule>();

const directories: Awaited<ReturnType<typeof temporaryTestDirectory>>[] = [];

async function open(databasePath?: string, clock?: Clock) {
  const builder = Test.createTestingModule({
    imports: [DatabaseTestingModule.forRoot(databasePath), ProjectsModule]
  });

  if (clock) builder.overrideProvider(Clock).useValue(clock);

  const module = await builder.compile();

  modules.add(module);
  await module.init();

  return module;
}

async function fileDatabase() {
  const directory = await temporaryTestDirectory();

  directories.push(directory);

  return `${directory.path}/projects.sqlite`;
}

async function close(module: TestingModule) {
  await module.close();
  modules.delete(module);
}

afterEach(async () => {
  try {
    await Promise.all([...modules].map(close));
  } finally {
    await Promise.all(directories.splice(0).map((directory) => directory[Symbol.asyncDispose]()));
  }
});

class ProjectClock extends Clock {
  time = 100_000;

  override now(): number {
    return this.time;
  }
}

describe('ProjectsService', () => {
  test('enforces validation, distinguishes missing records and pages accurately', async () => {
    const projects = (await open()).get(ProjectsService);
    const absent = projectIdSchema.parse(99999n);

    expect(await projects.find(absent)).toBeNull();
    await expect(projects.get(absent)).rejects.toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
    const first = await projects.create({ name: ' Physics ' });
    const second = await projects.create({ name: '😀'.repeat(100) });

    expect(first.name).toBe('Physics');
    expect((await projects.list({ limit: 1 })).next).toBe(second.id);
    expect((await projects.list({ limit: 1, before: second.id })).next).toBeNull();
    await expect(projects.rename({ id: first.id, name: '😀'.repeat(101) })).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    await expect(projects.setExam({ id: first.id, examOn: '2025-02-29' })).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect((await projects.get(first.id)).name).toBe('Physics');
    await expect(projects.setExam({ id: first.id, examOn: '2024-2-29' })).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect((await projects.setExam({ id: first.id, examOn: '2024-02-29' })).examOn).toBe(
      '2024-02-29'
    );
    await expect(projects.setExam({ id: absent, examOn: null })).rejects.toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
    expect((await projects.get(first.id)).examOn).toBe('2024-02-29');
  });

  test('large project IDs survive reads and deletion cascades, while constraints roll back', async () => {
    const module = await open();
    const projects = module.get(ProjectsService);
    const database = module.get(DatabaseService);
    const run = async (statement: ReturnType<typeof sql>) =>
      database.transaction([], async (tx) => tx.orm.run(statement));
    const id = projectIdSchema.parse(9007199254740993n);

    await run(
      sql`INSERT INTO projects (id, name, created_at, updated_at) VALUES (9007199254740993, 'Large', 1, 1)`
    );
    await run(
      sql`INSERT INTO sources (project_id, origin, kind, mime, name, size_bytes, sha256, created_at) VALUES (9007199254740993, 'attachment', 'text', 'text/plain', 'file', 1, zeroblob(32), 1)`
    );
    expect((await projects.get(id)).id).toBe(id);
    const created = await projects.create({ name: 'Next' });

    expect(created.id).toBeGreaterThan(id);
    expect((await projects.list({ limit: 1, before: created.id })).items[0]?.id).toBe(id);
    await run(
      sql`CREATE TRIGGER reject_rename BEFORE UPDATE ON projects BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(projects.rename({ id, name: 'New' })).rejects.toThrow();
    expect((await projects.get(id)).name).toBe('Large');
    const revision = (await database.revisions()).scopes.projects ?? 0n;

    await expect(
      projects.rename({ id: projectIdSchema.parse(1n), name: 'Absent' })
    ).rejects.toThrow(expect.objectContaining({ kind: 'not_found' }));
    expect((await database.revisions()).scopes.projects).toBe(revision);
    expect(await projects.delete(id)).toBe(true);
    expect((await database.revisions()).scopes.projects).toBe(revision + 1n);
    expect(await database.read(async (tx) => tx.orm.all(sql`SELECT * FROM sources`))).toHaveLength(
      1
    );
    await expect(
      run(sql`INSERT INTO projects (name, created_at, updated_at) VALUES ('', 1, 1)`)
    ).rejects.toThrow();
  });

  test('a custom icon survives reopening and renaming; automatic mode restores the default', async () => {
    const path = await fileDatabase();
    const module = await open(path);
    const { id } = await module.get(ProjectsService).create({ name: 'Cell Biology' });
    const monogram = { kind: 'monogram', value: 'BIO', color: 'neutral' } as const;

    await module.get(ProjectsService).setIcon({ id, icon: monogram });
    await close(module);
    const projects = (await open(path)).get(ProjectsService);

    expect((await projects.get(id)).icon).toStrictEqual(monogram);
    await projects.rename({ id, name: 'Advanced Biology' });
    expect((await projects.get(id)).icon).toStrictEqual(monogram);
    await projects.setIcon({ id, icon: { kind: 'automatic', color: 'neutral' } });
    expect((await projects.get(id)).icon).toStrictEqual({ kind: 'automatic', color: 'neutral' });
    await expect(
      projects.setIcon({ id: projectIdSchema.parse(99999n), icon: monogram })
    ).rejects.toThrow(expect.objectContaining({ kind: 'not_found' }));
  });

  test('rich icons keep their variant and color across reopening', async () => {
    const path = await fileDatabase();
    let module = await open(path);
    const { id } = await module.get(ProjectsService).create({ name: 'Biology' });
    const variants: ProjectIcon[] = [
      { kind: 'symbol', value: 'atom', color: 'violet' },
      { kind: 'emoji', value: '📚', color: 'blue' },
      { kind: 'automatic', color: 'green' }
    ];

    for (const icon of variants) {
      await module.get(ProjectsService).setIcon({ id, icon });
      await close(module);
      module = await open(path);
      expect((await module.get(ProjectsService).get(id)).icon).toStrictEqual(icon);
    }
  });

  test('timestamps come from the injected clock', async () => {
    const clock = new ProjectClock();
    const projects = (await open(undefined, clock)).get(ProjectsService);
    const project = await projects.create({ name: 'First' });

    expect(project.createdAt).toBe(100n);
    clock.time += 2_000;
    await projects.rename({ id: project.id, name: 'Second' });
    expect((await projects.get(project.id)).updatedAt).toBe(102n);
  });

  test('Nest contexts keep their own databases', async () => {
    const left = (await open()).get(ProjectsService);
    const right = (await open()).get(ProjectsService);

    await left.create({ name: 'Left only' });
    expect((await left.list({ limit: 10 })).items.map(({ name }) => name)).toStrictEqual([
      'Left only'
    ]);
    expect((await right.list({ limit: 10 })).items).toHaveLength(0);
  });

  test('ensure reuses the oldest project with the same name', async () => {
    const projects = (await open()).get(ProjectsService);
    const first = await projects.ensure({ name: 'Chemistry ' });

    await projects.create({ name: 'Chemistry' });
    expect((await projects.ensure({ name: 'Chemistry' })).id).toBe(first.id);
  });

  test('note membership requires both the project and the note', async () => {
    const projects = (await open()).get(ProjectsService);
    const { id } = await projects.create({ name: 'Notes' });
    const noteId = noteIdSchema.parse(1n);

    await expect(projects.addNote({ projectId: id, noteId })).rejects.toThrow(
      expect.objectContaining({ kind: 'not_found', message: 'Note not found' })
    );
    await expect(
      projects.removeNote({ projectId: projectIdSchema.parse(99999n), noteId })
    ).rejects.toThrow(expect.objectContaining({ kind: 'not_found' }));
  });
});
