import { sql } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Covers private account persistence, atomic refresh rotation, concurrent sign-in    │
 * │ rejection, listener cleanup on cancel or scope close, and rollback when sign-out         │
 * │ persistence fails.                                                                       │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Uses a test database and managed auth session to assert rollback and cleanup behavior. │
 * │ - Uses database fixtures to verify service-visible invariants and failures.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite uses real SQLite fixtures and service dependencies; domain state remains owned │
 * │ by the feature implementation.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { preferences } from '@study/db';
import { AuthManager, SignIn, ChatGptSession, transaction } from '@study/server';
import { test } from '@study/testing';
import { Layer } from 'effect';

import { Auth } from '#server/features/auth/index';

const account = { subject: 'person', clientId: 'client', refreshToken: 'secret', sharing: true };

/** Auth over a fresh database, optionally reopened over a persisted account. */
async function openAuth(
  { feature, createTestResources }: Pick<test.server.Context, 'feature' | 'createTestResources'>,
  persisted?: typeof account & { email?: string }
) {
  const manager = new AuthManager({ issuer: 'http://localhost', saveRefresh: async () => {} });

  createTestResources().defer(() => manager.dispose());
  const host = await feature(
    Auth.layer.pipe(
      Layer.provide(
        Layer.succeed(ChatGptSession, { manager, issuer: 'http://localhost', hostId: 'test' })
      )
    )
  );

  if (persisted) {
    host.context.db.orm
      .insert(preferences)
      .values({ scope: 'private.chatgpt', key: 'account', value: JSON.stringify(persisted) })
      .run();
    await host.reopen();
  }

  const storedToken = () =>
    JSON.parse(host.context.db.orm.select().from(preferences).get()!.value).refreshToken;

  return { host, manager, storedToken, auth: await host.use(Auth) };
}

const redirect = (url: string) => new URL(new URL(url).searchParams.get('redirect_uri')!);

test.server.stable(
  'auth uses private SQLite account and guards refresh rotation',
  async ({ feature, createTestResources, expect }) => {
    const { auth } = await openAuth({ feature, createTestResources });

    expect(await auth.status()).toStrictEqual({ signedIn: false, email: null, sharing: false });
    expect(await auth.publicAccount()).toBeUndefined();
    await expect(
      auth.rotateRefreshToken({ previous: account, token: 'new' })
    ).rejects.toBeDefined();
    const first = await auth.startSignIn({});

    expect(await auth.cancelSignIn({ attemptId: 'stale' })).toBe(false);
    expect(await auth.cancelSignIn({ attemptId: first.attemptId })).toBe(true);
    await expect(auth.finishSignIn({ attemptId: first.attemptId })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
  }
);

test.server.stable(
  'persisted account is public-safe and refresh rotation is atomic',
  async ({ feature, createTestResources, expect }) => {
    const persisted = { ...account, email: 'p@example.test' };
    const { auth, manager, storedToken } = await openAuth(
      { feature, createTestResources },
      persisted
    );

    expect(manager.sessionConfigured).toBe(true);
    expect(await auth.publicAccount()).toStrictEqual({
      subject: 'person',
      email: 'p@example.test',
      sharing: true
    });
    await auth.rotateRefreshToken({ previous: persisted, token: 'rotated' });
    await auth.rotateRefreshToken({ previous: persisted, token: 'rotated' });
    await expect(
      auth.rotateRefreshToken({ previous: persisted, token: 'other' })
    ).rejects.toBeDefined();
    expect(storedToken()).toBe('rotated');
    await auth.signOut();
    expect((await auth.status()).signedIn).toBe(false);
  }
);

test.server.stable(
  'concurrent finish rejects and cancelling closes the real listener',
  async ({ feature, createTestResources, expect }) => {
    const { auth } = await openAuth({ feature, createTestResources });
    const attempt = await auth.startSignIn({});
    const pending = auth.finishSignIn({ attemptId: attempt.attemptId });

    await expect(auth.finishSignIn({ attemptId: attempt.attemptId })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    expect(await auth.cancelSignIn({ attemptId: attempt.attemptId })).toBe(true);
    await expect(pending).rejects.toMatchObject({ kind: 'cancelled' });
    await expect(fetch(redirect(attempt.url))).rejects.toThrow();
  }
);

test.server.stable(
  'failed sign-out persistence restores the account and session',
  async ({ feature, createTestResources, expect }) => {
    const { auth, host, storedToken } = await openAuth({ feature, createTestResources }, account);

    host.context.db.orm.run(
      sql`CREATE TRIGGER reject_auth_delete BEFORE DELETE ON preferences WHEN OLD.scope = 'private.chatgpt' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(auth.signOut()).rejects.toBeDefined();
    expect((await auth.status()).signedIn).toBe(true);
    expect(storedToken()).toBe('secret');
  }
);

test.server.stable(
  'closing the service scope closes an unfinished listener',
  async ({ feature, createTestResources, expect }) => {
    const { auth, host } = await openAuth({ feature, createTestResources });
    const attempt = await auth.startSignIn({});

    await host.close();
    await expect(fetch(redirect(attempt.url))).rejects.toThrow();
  }
);

test.server.stable(
  'cancelling during listener acquisition releases the acquired listener',
  async ({ feature, createTestResources, expect }) => {
    const { auth } = await openAuth({ feature, createTestResources });
    const original = SignIn.start;
    const acquired = Promise.withResolvers<string>();
    const gate = Promise.withResolvers<void>();

    createTestResources().defer(() => {
      gate.resolve();
      SignIn.start = original;
    });
    SignIn.start = async (options) => {
      const signin = await original(options);

      acquired.resolve(signin.url);
      await gate.promise;

      return signin;
    };
    const starting = auth.startSignIn({});
    const callback = redirect(await acquired.promise);

    await auth.cancelSignIn({});
    gate.resolve();
    await starting.catch(() => undefined);
    await expect(fetch(callback)).rejects.toThrow();
  }
);

test.server.stable(
  'API keys stay private and persist independently',
  async ({ feature, createTestResources, expect }) => {
    const { auth, host } = await openAuth({ feature, createTestResources });
    const before = await auth.credentialGeneration();
    const invalid = { kind: 'invalid_input' };

    await auth.saveApiKey({ provider: 'anthropic', apiKey: 'test-secret' });
    expect(await auth.apiKey('anthropic')).toBe('test-secret');
    expect(await auth.credentialGeneration()).not.toBe(before);
    const catalog = await auth.providers();

    expect(catalog.find((provider) => provider.id === 'anthropic')?.configured).toBe(true);
    expect(JSON.stringify(catalog)).not.toContain('test-secret');
    await expect(auth.saveApiKey({ provider: 'unknown', apiKey: 'test' })).rejects.toMatchObject(
      invalid
    );
    await expect(auth.saveApiKey({ provider: 'anthropic', apiKey: ' ' })).rejects.toMatchObject(
      invalid
    );
    expect(await host.run(transaction(Auth.validateBackup))).toBe(false);
    await host.run(transaction(Auth.sanitizeBackup));
    expect(await host.run(transaction(Auth.validateBackup))).toBe(true);
    expect((await auth.providers()).every((provider) => !provider.configured)).toBe(true);
    await auth.saveApiKey({ provider: 'anthropic', apiKey: 'replacement-secret' });
    await auth.saveApiKey({ provider: 'anthropic', apiKey: null });
    await expect(auth.apiKey('anthropic')).rejects.toMatchObject({ kind: 'auth' });
  }
);
