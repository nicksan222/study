/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises structured project icons across SQLite reopen and missing-subject        │
 * │ failures.                                                                                │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Verifies persisted glyph modes and theme accent choices.                               │
 * │ - Checks automatic initials survive canonical subject mutations.                         │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses the project store and real database without replacing the persistence boundary.     │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { projectIdSchema } from '@study/contracts';
import type { ProjectIcon, ProjectId } from '@study/contracts';
import { transaction, useStore } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer, Schema } from 'effect';

import { ProjectsStore } from './index.ts';

/** The project store over a fresh database that can be reopened like a restarted process. */
async function openStore(feature: test.server.Context['feature'], name: string) {
  const host = await feature(Layer.empty);
  const { id } = await host.run(
    transaction((tx) => tx.store(ProjectsStore).createProject({ name }))
  );

  return {
    host,
    id,
    setIcon: (icon: ProjectIcon, project: ProjectId = id) =>
      host.run(transaction((tx) => tx.store(ProjectsStore).setIcon({ id: project, icon }))),
    rename: (name: string) =>
      host.run(transaction((tx) => tx.store(ProjectsStore).renameProject({ id, name }))),
    icon: async () =>
      (await host.run(Effect.flatMap(useStore(ProjectsStore), (store) => store.project(id)))).icon
  };
}

test.server.stable(
  'custom subject icon persists across SQLite reopen and automatic mode restores title-derived identity',
  async ({ feature, expect }) => {
    const { host, setIcon, rename, icon } = await openStore(feature, 'Cell Biology');
    const monogram = { kind: 'monogram', value: 'BIO', color: 'neutral' } as const;

    await setIcon(monogram);
    await host.reopen();
    expect(await icon()).toStrictEqual(monogram);
    await rename('Advanced Biology');
    expect(await icon()).toStrictEqual(monogram);
    await setIcon({ kind: 'automatic', color: 'neutral' });
    expect(await icon()).toStrictEqual({ kind: 'automatic', color: 'neutral' });
    await expect(
      setIcon(monogram, Schema.decodeUnknownSync(projectIdSchema)(99999n))
    ).rejects.toMatchObject({ kind: 'not_found' });
  }
);

test.server.stable(
  'rich icons persist their typed variant and color across SQLite reopen',
  async ({ feature, expect }) => {
    const { host, setIcon, icon } = await openStore(feature, 'Biology');

    for (const variant of [
      { kind: 'symbol', value: 'atom', color: 'violet' },
      { kind: 'emoji', value: '📚', color: 'blue' },
      { kind: 'automatic', color: 'green' }
    ] as const) {
      await setIcon(variant);
      await host.reopen();
      expect(await icon()).toStrictEqual(variant);
    }
  }
);
