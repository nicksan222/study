import { afterEach, describe, expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';
import type { TestApp } from '../../test/testing/create-test-app.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { sql } from '../core/database/index.ts';
import { AuthRepository } from './auth.repository.ts';
import { AuthService } from './auth.service.ts';

const apps: TestApp[] = [];

async function open() {
  const app = await createTestApp();

  apps.push(app);

  return app;
}

afterEach(async () => {
  await Promise.all(apps.splice(0).map((app) => app.close()));
});

const account = {
  subject: 'user-1',
  clientId: 'client',
  refreshToken: 'refresh',
  sharing: true,
  email: 'person@example.com'
};

function persistAccount(app: TestApp) {
  app
    .get(DatabaseService)
    .transaction([], (tx) => app.get(AuthRepository).saveAccount(tx, account));
}

describe('AuthService', () => {
  test('starts signed out and refuses to rotate a token nobody saved', async () => {
    const auth = (await open()).get(AuthService);

    expect(auth.status()).toStrictEqual({ signedIn: false, email: null, sharing: false });
    expect(auth.publicAccount()).toBeUndefined();
    expect(() => auth.rotateRefreshToken({ previous: account, token: 'next' })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
  });

  test('cancelling only affects the pending attempt and closes its listener', async () => {
    const auth = (await open()).get(AuthService);
    const attempt = auth.startSignIn({ reconsent: false });
    const redirect = new URL(new URL(attempt.url).searchParams.get('redirect_uri') ?? '');
    const finishing = auth.finishSignIn({ attemptId: attempt.attemptId });

    await expect(auth.finishSignIn({ attemptId: attempt.attemptId })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    expect(auth.cancelSignIn({ attemptId: crypto.randomUUID() })).toBe(false);
    expect(auth.cancelSignIn({ attemptId: attempt.attemptId })).toBe(true);
    await expect(finishing).rejects.toMatchObject({ kind: 'cancelled' });
    await expect(auth.finishSignIn({ attemptId: attempt.attemptId })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await expect(fetch(redirect)).rejects.toThrow();
  });

  test('closing the app cancels a pending attempt', async () => {
    const app = await open();
    const auth = app.get(AuthService);
    const attempt = auth.startSignIn({ reconsent: false });
    const finishing = auth.finishSignIn({ attemptId: attempt.attemptId }).then(
      () => undefined,
      (error: unknown) => error
    );

    await app.close();
    expect(await finishing).toMatchObject({ kind: 'cancelled' });
  });

  test('a saved account rotates idempotently and signs out', async () => {
    const app = await open();
    const auth = app.get(AuthService);

    persistAccount(app);
    expect(auth.publicAccount()).toStrictEqual({
      subject: 'user-1',
      email: 'person@example.com',
      sharing: true
    });
    auth.rotateRefreshToken({ previous: account, token: 'rotated' });
    auth.rotateRefreshToken({ previous: account, token: 'rotated' });
    expect(() => auth.rotateRefreshToken({ previous: account, token: 'other' })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect((await auth.account())?.refreshToken).toBe('rotated');
    auth.signOut();
    expect(auth.status().signedIn).toBe(false);
  });

  test('a failed sign-out keeps the account', async () => {
    const app = await open();
    const auth = app.get(AuthService);

    persistAccount(app);
    app
      .get(DatabaseService)
      .transaction([], (tx) =>
        tx.orm.run(
          sql`CREATE TRIGGER keep_account BEFORE DELETE ON preferences BEGIN SELECT RAISE(ABORT, 'kept'); END`
        )
      );
    expect(() => auth.signOut()).toThrow();
    expect(auth.status().signedIn).toBe(true);
  });

  test('API keys are stored privately and never enter a backup', async () => {
    const app = await open();
    const auth = app.get(AuthService);
    const database = app.get(DatabaseService);
    const generation = auth.credentialGeneration();

    auth.saveApiKey({ provider: 'anthropic', apiKey: 'secret' });
    expect(auth.apiKey('anthropic')).toBe('secret');
    expect(auth.credentialGeneration()).not.toBe(generation);
    expect(auth.providers().find((provider) => provider.id === 'anthropic')).toStrictEqual({
      id: 'anthropic',
      name: 'Anthropic',
      configured: true
    });
    expect(() => auth.saveApiKey({ provider: 'unknown', apiKey: 'x' })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect(database.read((tx) => auth.validateBackup(tx))).toBe(false);
    database.transaction([], (tx) => auth.sanitizeBackup(tx));
    expect(database.read((tx) => auth.validateBackup(tx))).toBe(true);
    auth.saveApiKey({ provider: 'google', apiKey: 'key' });
    auth.saveApiKey({ provider: 'google', apiKey: null });
    expect(() => auth.apiKey('google')).toThrow(expect.objectContaining({ kind: 'auth' }));
  });
});

test('procedures report status and configured providers without secrets', async () => {
  const { client } = await open();

  expect(await client.auth.status({})).toStrictEqual({
    signedIn: false,
    email: null,
    sharing: false
  });
  await expect(client.auth.saveApiKey({ provider: 'groq', apiKey: ' ' })).rejects.toMatchObject({
    kind: 'invalid_input'
  });
  await client.auth.saveApiKey({ provider: 'groq', apiKey: 'secret' });
  const providers = await client.auth.providers({});

  expect(providers.find((provider) => provider.id === 'groq')?.configured).toBe(true);
  expect(JSON.stringify(providers)).not.toContain('secret');
});
