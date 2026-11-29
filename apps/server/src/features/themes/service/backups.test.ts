/** @file Verifies that backup validation detects inconsistent theme identities. */

import { eq, themes } from '@study/db';
import { Database, ServerContext, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { validateBackup } from './backups.ts';
import { Themes } from './index.ts';

test.server.stable(
  'a backup cannot contain a theme with a mismatched identity',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());
    const layer = Themes.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const catalog = yield* Themes;
          const definition = { version: 1, id: 'imported', name: 'Imported', colors: {} };

          yield* catalog.importTheme({ json: JSON.stringify(definition) });
          expect(yield* transaction(validateBackup)).toBe(true);

          context.db.orm
            .update(themes)
            .set({ id: 'wrong-id' })
            .where(eq(themes.id, definition.id))
            .run();
          expect((yield* Effect.flip(transaction(validateBackup))).kind).toBe('invalid_input');
        }).pipe(Effect.provide(layer))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
