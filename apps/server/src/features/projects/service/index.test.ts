import type { ProjectId } from '@study/contracts';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Verifies project validation, lookup semantics, pagination, and mutations through   │
 * │ the feature service.                                                                     │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises projects enforce validation, distinguish missing records and page            │
 * │   accurately.                                                                            │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { sql } from '@study/db';
import { test } from '@study/testing';
import { Option } from 'effect';

import { Projects } from './index.ts';

test.server.stable(
  'projects enforce validation, distinguish missing records and page accurately',
  async ({ feature, expect }) => {
    const projects = await (await feature(Projects.layer)).use(Projects);
    const absent = 99999n as ProjectId;

    expect(Option.isNone(await projects.findProject(absent))).toBe(true);
    await expect(projects.project(absent)).rejects.toMatchObject({ kind: 'not_found' });
    const first = await projects.createProject({ name: ' Physics ' });
    const second = await projects.createProject({ name: '😀'.repeat(100) });

    expect(first.name).toBe('Physics');
    expect((await projects.projects({ limit: 1 })).next).toBe(second.id);
    expect((await projects.projects({ limit: 1, before: second.id })).next).toBeNull();
    await expect(
      projects.renameProject({ id: first.id, name: '😀'.repeat(101) })
    ).rejects.toMatchObject({ kind: 'invalid_input' });
    await expect(projects.setExam({ id: first.id, examOn: '2025-2-29' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    expect((await projects.project(first.id)).name).toBe('Physics');
    expect(await projects.setExam({ id: first.id, examOn: '2024-2-29' })).toBe(true);
    expect((await projects.project(first.id)).examOn).toBe('2024-02-29');
  }
);

test.server.stable(
  'large project IDs survive reads and deletion cascades, while constraints roll back',
  async ({ feature, expect }) => {
    const host = await feature(Projects.layer);
    const { orm } = host.context.db;
    const projects = await host.use(Projects);
    const id = 9007199254740993n as ProjectId;

    orm.run(
      sql`INSERT INTO projects (id, name, created_at, updated_at) VALUES (9007199254740993, 'Large', 1, 1)`
    );
    orm.run(
      sql`INSERT INTO sources (project_id, origin, kind, mime, name, size_bytes, sha256, created_at) VALUES (9007199254740993, 'attachment', 'text', 'text/plain', 'file', 1, zeroblob(32), 1)`
    );
    expect((await projects.project(id)).id).toBe(id);
    const created = await projects.createProject({ name: 'Next' });

    expect(created.id).toBe(9007199254740994n);
    expect((await projects.projects({ limit: 1, before: created.id })).items[0]?.id).toBe(id);
    orm.run(
      sql`CREATE TRIGGER reject_rename BEFORE UPDATE ON projects BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(projects.renameProject({ id, name: 'New' })).rejects.toBeDefined();
    expect((await projects.project(id)).name).toBe('Large');
    expect(await projects.deleteProject({ id })).toBe(true);
    expect(orm.all(sql`SELECT * FROM sources`)).toHaveLength(1);
    expect(() =>
      orm.run(sql`INSERT INTO projects (name, created_at, updated_at) VALUES ('', 1, 1)`)
    ).toThrow();
  }
);
