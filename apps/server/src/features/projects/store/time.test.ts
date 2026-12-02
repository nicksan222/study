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
import { transaction, useStore } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';
import { TestClock } from 'effect/testing';

import { ProjectsStore } from '#server/features/projects/store/index';

test.server.stable(
  'project timestamps use the captured native clock in SQLite transactions',
  async ({ feature, expect }) => {
    const clock = await Effect.runPromise(Effect.scoped(TestClock.make()));
    const { run } = await feature(Layer.empty, { clock });

    await Effect.runPromise(clock.setTime(100_000));
    const project = await run(
      transaction((tx) => tx.store(ProjectsStore).createProject({ name: 'First' }))
    );

    expect(project.createdAt).toBe(100n);
    await Effect.runPromise(clock.adjust('2 seconds'));
    await run(
      transaction((tx) => tx.store(ProjectsStore).renameProject({ id: project.id, name: 'Second' }))
    );
    const updated = await run(
      Effect.flatMap(useStore(ProjectsStore), (store) => store.project(project.id))
    );

    expect(updated.updatedAt).toBe(102n);
  }
);

test.server.stable(
  'project stores retain their own SQLite context',
  async ({ feature, expect }) => {
    const left = await feature(Layer.empty);
    const right = await feature(Layer.empty);

    await left.run(
      transaction((tx) => tx.store(ProjectsStore).createProject({ name: 'Left only' }))
    );
    const projects = (host: typeof left) =>
      host.run(Effect.flatMap(useStore(ProjectsStore), (store) => store.projects({ limit: 10 })));

    expect((await projects(left)).map(({ name }) => name)).toStrictEqual(['Left only']);
    expect(await projects(right)).toHaveLength(0);
  }
);
