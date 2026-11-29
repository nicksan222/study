import { test } from '@study/testing';

import { assertDiagnostics, lintRule } from '../test/utils.ts';

const rule = 'no-service-layer-provision';

const diagnostic =
  'Compose Settings.layer at the application boundary and consume Settings in this operation.';

test.unit.stable(
  'reports foreign feature layers provided inside service operations through aliases',
  async ({ assert, expect }) => {
    const path = 'src/features/notes/service/example.ts';

    assertDiagnostics(
      { assert, expect },
      rule,
      await lintRule({ assert }, rule, {
        [path]: `import { Effect as E } from 'effect';
import { provide as inject } from 'effect/Effect';
import { Settings as Preferences } from '#server/features/settings/index';
const layer = Preferences.layer;
export const read = () => work.pipe(E.provide(Preferences.layer));
export const update = () => inject(work, layer);`
      }),
      [
        [path, diagnostic],
        [path, diagnostic]
      ]
    );
  }
);

test.unit.stable('reports feature layers inside composed providers', async ({ assert, expect }) => {
  const path = 'src/features/notes/service/example.ts';

  assertDiagnostics(
    { assert, expect },
    rule,
    await lintRule({ assert }, rule, {
      [path]: `import { Effect, Layer as L, pipe } from 'effect';
import { mergeAll as combine } from 'effect/Layer';
import { Settings as Preferences } from '#server/features/settings/index';
const { layer: preferences } = Preferences;
const layers = [infrastructure, preferences];
const merged = combine(...layers);
const merge = L.merge;
const supply = L.provideMerge;
export const joined = () => work.pipe(Effect.provide(merged));
export const piped = () => work.pipe(Effect.provide(infrastructure.pipe(supply(merged))));
export const functionPipe = () => work.pipe(Effect.provide(pipe(infrastructure, L.provide(merged))));
export const composed = () => Effect.provide(work, merge(infrastructure, preferences));
export const listed = () => Effect.provide(layers)(work);`
    }),
    [
      [path, diagnostic],
      [path, diagnostic],
      [path, diagnostic],
      [path, diagnostic],
      [path, diagnostic]
    ]
  );
});

test.unit.stable(
  'reports canonical layers provided by operations of the same feature',
  async ({ assert, expect }) => {
    const diagnostic =
      'Compose Catalog.layer at the application boundary and consume Catalog in this operation.';
    const entry = 'src/features/catalog/service/index.ts';
    const operations = 'src/features/catalog/service/operations.ts';

    assertDiagnostics(
      { assert, expect },
      rule,
      await lintRule({ assert }, rule, {
        [entry]: `import { Effect, Layer } from 'effect';
import { defineService as service } from '@study/server';
export const Catalog = service('study/Catalog', make);
const layer = Catalog.layer;
export const stock = () => work.pipe(Effect.provide(layer));
export const composition = workLayer.pipe(Layer.provide(Catalog.layer));`,
        [operations]: `import { Effect } from 'effect';
import { Catalog } from './index';
export const read = () => work.pipe(Effect.provide(Catalog.layer));`
      }),
      [
        [entry, diagnostic],
        [operations, diagnostic]
      ]
    );
  }
);

test.unit.stable('retains composition and non-feature provisioning', async ({ assert, expect }) => {
  const provision = `import { Effect } from 'effect';
import { Settings } from '#server/features/settings/index';
export const run = () => work.pipe(Effect.provide(Settings.layer));`;

  expect(
    await lintRule({ assert }, rule, {
      'src/features/notes/service/example.ts': `import { Effect, Layer } from 'effect';
import { BunFileSystem } from '@effect/platform-bun';
import { Notes } from '#server/features/notes/index';
import { Settings } from '#server/features/settings/index';
export const infra = () => work.pipe(Effect.provide(BunFileSystem.layer));
export const configured = () => work.pipe(Effect.provideService(Settings, value));
export const composition = feature.pipe(Layer.provide(Settings.layer));
export const inertLayer = work.pipe(Effect.provide(Layer.succeed(Registry, Settings.layer)));
export const ownComposition = feature.pipe(Layer.provide(Notes.layer));
export function shadowed(Settings: { layer: unknown }) {
  return work.pipe(Effect.provide(Settings.layer));
}
export function shadowedLayer(Layer: { mergeAll: (value: unknown) => unknown }) {
  return work.pipe(Effect.provide(Layer.mergeAll(Settings.layer)));
}`,
      'src/features/notes/service/example.test.ts': provision,
      'src/features/notes/workflows/example.ts': provision,
      'src/features/notes/tools/example.ts': provision,
      'src/runtime/example.ts': provision
    })
  ).toStrictEqual([]);
});
