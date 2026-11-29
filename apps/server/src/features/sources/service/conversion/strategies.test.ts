/** @file Verifies that the conversion catalog follows the persisted app language. */

import { Language } from '@study/contracts';
import { Database, ServerContext } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Settings } from '#server/features/settings/index';
import { Sources } from '#server/features/sources/index';

test.server.stable(
  'conversion strategies use the current language without rebuilding the service',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());
    const services = Layer.mergeAll(Settings.layer, Sources.layer).pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context }))
    );

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const sources = yield* Sources;
          const settings = yield* Settings;
          const current = yield* settings.appSettings();

          expect(yield* sources.conversionStrategies()).toContainEqual({
            id: 'chatgpt',
            name: 'AI text conversion',
            supportedInputs: ['text', 'pdf']
          });
          yield* settings.saveAppSettings({ ...current, language: Language.ITALIAN });
          expect(yield* sources.conversionStrategies()).toContainEqual({
            id: 'chatgpt',
            name: 'Conversione testo con IA',
            supportedInputs: ['text', 'pdf']
          });
        }).pipe(Effect.provide(services))
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
