import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { DatabaseTestingModule } from '../../test/testing/database-testing.module.ts';
import { ChatGptSignInService } from '../core/ai/providers/chatgpt/chatgpt-signin.service.ts';
import { Clock } from '../core/clock/clock.service.ts';
import { DatabaseService } from '../core/database/database.service.ts';
import { sql } from '../core/database/index.ts';
import { HttpFetch } from '../core/http/http-fetch.service.ts';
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

  test('starts signed out and refuses to rotate a token nobody saved', () => {
    expect(auth.status()).toStrictEqual({ signedIn: false, email: null, sharing: false });
    expect(auth.publicAccount()).toBeUndefined();
    expect(() => auth.rotateRefreshToken({ previous: account, token: 'next' })).toThrow(
      expect.objectContaining({ kind: 'invalid_input' })
    );
  });

  test('cancelling only affects the pending attempt and closes its listener', async () => {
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

  test('closing the Nest context cancels a pending attempt', async () => {
    const attempt = auth.startSignIn({ reconsent: false });
    const finishing = auth.finishSignIn({ attemptId: attempt.attemptId }).then(
      () => undefined,
      (error: unknown) => error
    );

    await module!.close();
    module = undefined;
    expect(await finishing).toMatchObject({ kind: 'cancelled' });
  });

  test('commits the account and advances the auth revision when sign-in finishes', async () => {
    const attempt = auth.startSignIn({ callbackUrl: 'http://127.0.0.1:49152/auth/callback' });
    const authorization = new URL(attempt.url);
    const revision = database.revisions().scopes.auth ?? 0n;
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
    expect(database.read((tx) => repository.account(tx))).toStrictEqual(account);
    expect(database.revisions().scopes.auth).toBe(revision + 1n);
  });

  test('a saved account rotates idempotently and signs out', async () => {
    database.transaction([], (tx) => repository.saveAccount(tx, account));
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

  test('a failed sign-out keeps the account', () => {
    database.transaction([], (tx) => repository.saveAccount(tx, account));
    database.transaction([], (tx) =>
      tx.orm.run(
        sql`CREATE TRIGGER keep_account BEFORE DELETE ON preferences BEGIN SELECT RAISE(ABORT, 'kept'); END`
      )
    );
    expect(() => auth.signOut()).toThrow();
    expect(auth.status().signedIn).toBe(true);
  });

  test('API keys are stored privately and never enter a backup', () => {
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
