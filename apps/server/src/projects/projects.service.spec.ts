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

    expect(projects.find(absent)).toBeNull();
    expect(() => projects.get(absent)).toThrow(expect.objectContaining({ kind: 'not_found' }));
    const first = projects.create({ name: ' Physics ' });
    const second = projects.create({ name: '😀'.repeat(100) });

    expect(first.name).toBe('Physics');
    expect(projects.list({ limit: 1 }).next).toBe(second.id);
    expect(projects.list({ limit: 1, before: second.id }).next).toBeNull();
    expect(() => projects.rename({ id: first.id, name: '😀'.repeat(101) })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect(() => projects.setExam({ id: first.id, examOn: '2025-02-29' })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect(projects.get(first.id).name).toBe('Physics');
    expect(() => projects.setExam({ id: first.id, examOn: '2024-2-29' })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect(projects.setExam({ id: first.id, examOn: '2024-02-29' }).examOn).toBe('2024-02-29');
    expect(() => projects.setExam({ id: absent, examOn: null })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
    expect(projects.get(first.id).examOn).toBe('2024-02-29');
  });

  test('large project IDs survive reads and deletion cascades, while constraints roll back', async () => {
    const module = await open();
    const projects = module.get(ProjectsService);
    const database = module.get(DatabaseService);
    const run = (statement: ReturnType<typeof sql>) =>
      database.transaction([], (tx) => tx.orm.run(statement));
    const id = projectIdSchema.parse(9007199254740993n);

    run(
      sql`INSERT INTO projects (id, name, created_at, updated_at) VALUES (9007199254740993, 'Large', 1, 1)`
    );
    run(
      sql`INSERT INTO sources (project_id, origin, kind, mime, name, size_bytes, sha256, created_at) VALUES (9007199254740993, 'attachment', 'text', 'text/plain', 'file', 1, zeroblob(32), 1)`
    );
    expect(projects.get(id).id).toBe(id);
    const created = projects.create({ name: 'Next' });

    expect(created.id).toBe(9007199254740994n);
    expect(projects.list({ limit: 1, before: created.id }).items[0]?.id).toBe(id);
    run(
      sql`CREATE TRIGGER reject_rename BEFORE UPDATE ON projects BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    expect(() => projects.rename({ id, name: 'New' })).toThrow();
    expect(projects.get(id).name).toBe('Large');
    const revision = database.revisions().scopes.projects ?? 0n;

    expect(() => projects.rename({ id: projectIdSchema.parse(1n), name: 'Absent' })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
    expect(database.revisions().scopes.projects).toBe(revision);
    expect(projects.delete(id)).toBe(true);
    expect(database.revisions().scopes.projects).toBe(revision + 1n);
    expect(database.read((tx) => tx.orm.all(sql`SELECT * FROM sources`))).toHaveLength(1);
    expect(() =>
      run(sql`INSERT INTO projects (name, created_at, updated_at) VALUES ('', 1, 1)`)
    ).toThrow();
  });

  test('a custom icon survives reopening and renaming; automatic mode restores the default', async () => {
    const path = await fileDatabase();
    const module = await open(path);
    const { id } = module.get(ProjectsService).create({ name: 'Cell Biology' });
    const monogram = { kind: 'monogram', value: 'BIO', color: 'neutral' } as const;

    module.get(ProjectsService).setIcon({ id, icon: monogram });
    await close(module);
    const projects = (await open(path)).get(ProjectsService);

    expect(projects.get(id).icon).toStrictEqual(monogram);
    projects.rename({ id, name: 'Advanced Biology' });
    expect(projects.get(id).icon).toStrictEqual(monogram);
    projects.setIcon({ id, icon: { kind: 'automatic', color: 'neutral' } });
    expect(projects.get(id).icon).toStrictEqual({ kind: 'automatic', color: 'neutral' });
    expect(() => projects.setIcon({ id: projectIdSchema.parse(99999n), icon: monogram })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
  });

  test('rich icons keep their variant and color across reopening', async () => {
    const path = await fileDatabase();
    let module = await open(path);
    const { id } = module.get(ProjectsService).create({ name: 'Biology' });
    const variants: ProjectIcon[] = [
      { kind: 'symbol', value: 'atom', color: 'violet' },
      { kind: 'emoji', value: '📚', color: 'blue' },
      { kind: 'automatic', color: 'green' }
    ];

    for (const icon of variants) {
      module.get(ProjectsService).setIcon({ id, icon });
      await close(module);
      module = await open(path);
      expect(module.get(ProjectsService).get(id).icon).toStrictEqual(icon);
    }
  });

  test('timestamps come from the injected clock', async () => {
    const clock = new ProjectClock();
    const projects = (await open(undefined, clock)).get(ProjectsService);
    const project = projects.create({ name: 'First' });

    expect(project.createdAt).toBe(100n);
    clock.time += 2_000;
    projects.rename({ id: project.id, name: 'Second' });
    expect(projects.get(project.id).updatedAt).toBe(102n);
  });

  test('Nest contexts keep their own databases', async () => {
    const left = (await open()).get(ProjectsService);
    const right = (await open()).get(ProjectsService);

    left.create({ name: 'Left only' });
    expect(left.list({ limit: 10 }).items.map(({ name }) => name)).toStrictEqual(['Left only']);
    expect(right.list({ limit: 10 }).items).toHaveLength(0);
  });

  test('ensure reuses the oldest project with the same name', async () => {
    const projects = (await open()).get(ProjectsService);
    const first = projects.ensure({ name: 'Chemistry ' });

    projects.create({ name: 'Chemistry' });
    expect(projects.ensure({ name: 'Chemistry' }).id).toBe(first.id);
  });

  test('note membership requires both the project and the note', async () => {
    const projects = (await open()).get(ProjectsService);
    const { id } = projects.create({ name: 'Notes' });
    const noteId = noteIdSchema.parse(1n);

    expect(() => projects.addNote({ projectId: id, noteId })).toThrow(
      expect.objectContaining({ kind: 'not_found', message: 'Note not found' })
    );
    expect(() => projects.removeNote({ projectId: projectIdSchema.parse(99999n), noteId })).toThrow(
      expect.objectContaining({ kind: 'not_found' })
    );
  });
});
