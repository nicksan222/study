/** @file Verifies that backups never retain API keys and credentials stay private. */

import { AuthManager, ChatGptSession, Database, ServerContext, transaction } from '@study/server';
import { test } from '@study/testing';
import { Effect, Layer } from 'effect';

import { Auth } from '#server/features/auth/index';

import { sanitizeBackup, validateBackup } from './backups.ts';

test.server.stable(
  'API keys stay private and are removed from backups',
  async ({ databases, expect }) => {
    const location = await databases();
    const context = new ServerContext(await location.open());
    const manager = new AuthManager({ issuer: 'http://localhost', saveRefresh: async () => {} });
    const layer = Auth.layer.pipe(
      Layer.provideMerge(Layer.succeed(Database, { store: context })),
      Layer.provide(Layer.succeed(ChatGptSession, { manager, issuer: 'http://localhost' }))
    );

    try {
      await Effect.runPromise(
        Effect.gen(function* () {
          const auth = yield* Auth;
          const before = yield* auth.credentialGeneration();

          yield* auth.saveApiKey({ provider: 'anthropic', apiKey: 'test-secret' });
          expect(yield* auth.apiKey('anthropic')).toBe('test-secret');
          expect(yield* auth.credentialGeneration()).not.toBe(before);
          const catalog = yield* auth.providers();

          expect(catalog.find((provider) => provider.id === 'anthropic')?.configured).toBe(true);
          expect(JSON.stringify(catalog)).not.toContain('test-secret');
          expect(
            (yield* Effect.flip(auth.saveApiKey({ provider: 'unknown', apiKey: 'test' }))).kind
          ).toBe('invalid_input');
          expect(
            (yield* Effect.flip(auth.saveApiKey({ provider: 'anthropic', apiKey: ' ' }))).kind
          ).toBe('invalid_input');
          expect(yield* transaction(validateBackup)).toBe(false);
          yield* transaction(sanitizeBackup);
          expect(yield* transaction(validateBackup)).toBe(true);
          expect((yield* auth.providers()).every((provider) => !provider.configured)).toBe(true);
          yield* auth.saveApiKey({ provider: 'anthropic', apiKey: 'replacement-secret' });
          yield* auth.saveApiKey({ provider: 'anthropic', apiKey: null });
          expect((yield* Effect.flip(auth.apiKey('anthropic'))).kind).toBe('auth');
        }).pipe(Effect.provide(layer), Effect.scoped)
      );
    } finally {
      context.close();
      await location.cleanup();
    }
  }
);
