import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { ChatGptSignInService } from '#core/ai/providers/chatgpt/chatgpt-signin.service';
import { Clock } from '#core/clock/clock.service';
import { DatabaseService } from '#core/database/database.service';
import { preferences, sql } from '#core/database/index';
import { HttpFetch } from '#core/http/http-fetch.service';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { AuthRepository } from './auth.repository.ts';
import { AuthService } from './auth.service.ts';

const account = {
  subject: 'user-1',
  clientId: 'client',
  refreshToken: 'refresh',
  sharing: true,
  email: 'person@example.com'
};

describe('AuthService', () => {
  let module: TestingModule | undefined;
  let auth: AuthService;
  let database: DatabaseService;
  let repository: AuthRepository;
  let exchange: HttpFetch['fetch'];

  beforeEach(async () => {
    exchange = () => Promise.reject(new Error('Unexpected token exchange'));
    module = await Test.createTestingModule({
      imports: [DatabaseTestingModule.forRoot()],
      providers: [AuthService, AuthRepository, ChatGptSignInService, HttpFetch]
    })
      .overrideProvider(HttpFetch)
      .useValue({ fetch: (input, init) => exchange(input, init) } satisfies HttpFetch)
      .compile();
    await module.init();
    auth = module.get(AuthService);
    database = module.get(DatabaseService);
    repository = module.get(AuthRepository);
  });

  afterEach(async () => {
    await module?.close();
    module = undefined;
  });

  test('starts signed out and refuses to rotate a token nobody saved', async () => {
    expect(await auth.status()).toStrictEqual({ signedIn: false, email: null, sharing: false });
    expect(await auth.account()).toBeNull();
    await expect(auth.saveRefresh(account, 'next')).rejects.toMatchObject({
      kind: 'invalid_input'
    });
  });

  test('cancelling only affects the pending attempt and closes its listener', async () => {
    const attempt = await auth.startSignIn({ reconsent: false });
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

  test('sign-out cancels a sign-in still opening its device identity', async () => {
    const starting = auth.startSignIn({ reconsent: false });
    const signOut = auth.signOut();

    await expect(starting).rejects.toMatchObject({ kind: 'cancelled' });
    await signOut;
    expect((await auth.status()).signedIn).toBe(false);
  });

  test('closing the Nest context cancels a pending attempt', async () => {
    const attempt = await auth.startSignIn({ reconsent: false });
    const finishing = auth.finishSignIn({ attemptId: attempt.attemptId }).then(
      () => undefined,
      (error: unknown) => error
    );

    await module!.close();
    module = undefined;
    expect(await finishing).toMatchObject({ kind: 'cancelled' });
  });

  test('commits the account and advances the auth revision when sign-in finishes', async () => {
    const attempt = await auth.startSignIn({ callbackUrl: 'http://127.0.0.1:49152/auth/callback' });
    const authorization = new URL(attempt.url);
    const revision = (await database.revisions()).scopes.auth ?? 0n;
    const claims = {
      iss: authorization.origin,
      aud: account.clientId,
      sub: account.subject,
      email: account.email,
      nonce: authorization.searchParams.get('nonce'),
      exp: Number(module!.get(Clock).unixSeconds()) + 60
    };
    const payload = new TextEncoder()
      .encode(JSON.stringify(claims))
      .toBase64({ alphabet: 'base64url', omitPadding: true });

    exchange = () =>
      Promise.resolve(
        Response.json({
          id_token: `part.${payload}.part`,
          access_token: 'access',
          refresh_token: account.refreshToken,
          scope: 'chatgpt.tokens.use.direct'
        })
      );
    const callback = new URLSearchParams({
      state: authorization.searchParams.get('state')!,
      code: 'granted',
      client_id: account.clientId
    });

    expect(auth.receiveSignInCallback(callback)).toBe(true);
    await expect(auth.finishSignIn({ attemptId: attempt.attemptId })).resolves.toStrictEqual({
      signedIn: true,
      email: account.email,
      sharing: true
    });
    expect(await repository.account()).toStrictEqual(account);
    expect((await database.revisions()).scopes.auth).toBe(revision + 1n);
  });

  test('a saved account rotates idempotently and signs out', async () => {
    await repository.saveAccount(account);
    await auth.saveRefresh(account, 'rotated');
    await auth.saveRefresh(account, 'rotated');
    await expect(auth.saveRefresh(account, 'other')).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    expect((await auth.account())?.refreshToken).toBe('rotated');
    await auth.signOut();
    expect((await auth.status()).signedIn).toBe(false);
  });

  test('a failed sign-out keeps the account', async () => {
    await repository.saveAccount(account);
    const before = (await database.revisions()).scopes.auth;

    await repository['device'].transaction((tx) =>
      tx.orm.run(
        sql`CREATE TRIGGER keep_account BEFORE DELETE ON preferences BEGIN SELECT RAISE(ABORT, 'kept'); END`
      )
    );
    await expect(auth.signOut()).rejects.toThrow();
    expect((await auth.status()).signedIn).toBe(true);
    expect((await database.revisions()).scopes.auth).toBe(before);
  });

  test('API keys are stored privately and never enter a backup', async () => {
    await auth.saveApiKey({ provider: 'anthropic', apiKey: 'secret' });
    expect(await auth.apiKey('anthropic')).toBe('secret');
    expect((await auth.providers()).find((provider) => provider.id === 'anthropic')).toStrictEqual({
      id: 'anthropic',
      name: 'Anthropic',
      configured: true
    });
    await expect(auth.saveApiKey({ provider: 'unknown', apiKey: 'x' })).rejects.toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
    expect(await database.read((tx) => auth.validateBackup(tx))).toBe(true);
    await database.transaction([], (tx) =>
      tx.orm
        .insert(preferences)
        .values({ scope: 'private.ai-providers', key: 'anthropic', value: '"old"' })
        .run()
    );
    expect(await database.read((tx) => auth.validateBackup(tx))).toBe(false);
    await database.transaction([], (tx) => auth.sanitizeBackup(tx));
    expect(await database.read((tx) => auth.validateBackup(tx))).toBe(true);
    expect(await auth.apiKey('anthropic')).toBe('secret');
    await auth.saveApiKey({ provider: 'google', apiKey: 'key' });
    await auth.saveApiKey({ provider: 'google', apiKey: null });
    await expect(auth.apiKey('google')).rejects.toThrow(expect.objectContaining({ kind: 'auth' }));
  });
});
