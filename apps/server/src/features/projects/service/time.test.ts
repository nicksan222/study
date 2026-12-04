/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Checks that project timestamps come from the transaction’s captured clock and      │
 * │ remain isolated per database context.                                                    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Exercises project timestamps use the captured native clock in SQLite transactions.     │
 * │ - Checks focused behavior using the file’s test fixtures.                                │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Builds feature behavior through its service, store, RPC, or workflow test layer;         │
 * │ fixtures stay local to these tests.                                                      │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { test } from '@study/testing';
import { Effect } from 'effect';
import { TestClock } from 'effect/testing';

import { Projects } from './index.ts';

test.server.stable(
  'project timestamps use the captured native clock in SQLite transactions',
  async ({ feature, expect }) => {
    const clock = await Effect.runPromise(Effect.scoped(TestClock.make()));
    const projects = await (await feature(Projects.layer, { clock })).use(Projects);

    await Effect.runPromise(clock.setTime(100_000));
    const project = await projects.createProject({ name: 'First' });

    expect(project.createdAt).toBe(100n);
    await Effect.runPromise(clock.adjust('2 seconds'));
    await projects.renameProject({ id: project.id, name: 'Second' });

    expect((await projects.project({ id: project.id })).updatedAt).toBe(102n);
  }
);

test.server.stable('projects retain their own SQLite context', async ({ feature, expect }) => {
  const left = await (await feature(Projects.layer)).use(Projects);
  const right = await (await feature(Projects.layer)).use(Projects);

  await left.createProject({ name: 'Left only' });

  expect((await left.projects({ limit: 10 })).items.map(({ name }) => name)).toStrictEqual([
    'Left only'
  ]);
  expect((await right.projects({ limit: 10 })).items).toHaveLength(0);
});
