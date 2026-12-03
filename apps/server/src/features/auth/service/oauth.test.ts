import { sql } from '@study/db';
/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises OAuth completion and refresh races, ensuring public-safe account         │
 * │ persistence, restoration after persistence failure, and cancellation that aborts the     │
 * │ HTTP request and closes the listener.                                                    │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Uses a local HTTP peer to control OAuth token, refresh, and interruption races.        │
 * │ - Uses database fixtures to verify service-visible invariants and failures.              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ The suite uses real SQLite fixtures and service dependencies; domain state remains owned │
 * │ by the feature implementation.                                                           │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { preferences } from '@study/db';
import { AuthManager, ChatGptSession } from '@study/server';
import type { Account, AccessSeed } from '@study/server';
import { test } from '@study/testing';
import { Effect, Fiber, Layer } from 'effect';

import { Auth } from '#server/features/auth/index';

async function peer({ assert: assertions }: Pick<test.server.Context, 'assert'>) {
  const assert: test.Assert = assertions;

  let nonce = '';
  let issuer = '';
  let refreshStarted!: () => void;
  let releaseRefresh!: () => void;
  const refreshRequest = new Promise<void>((resolve) => {
    refreshStarted = resolve;
  });
  const refreshRelease = new Promise<void>((resolve) => {
    releaseRefresh = resolve;
  });
  let rotate = false;
  let blockToken = false;
  let tokenStarted!: () => void;
  let tokenClosed!: () => void;
  const tokenRequest = new Promise<void>((resolve) => {
    tokenStarted = resolve;
  });
  const tokenAbort = new Promise<void>((resolve) => {
    tokenClosed = resolve;
  });
  const server = Bun.serve({
    hostname: '127.0.0.1',
    port: 0,
    fetch: async (request) => {
      const body = await request.text();

      const form = new URLSearchParams(body);

      assert.ok(new URL(request.url).pathname === '/api/accounts/oauth/token');

      if (form.get('grant_type') === 'refresh_token') {
        if (rotate) {
          refreshStarted();
          await refreshRelease;

          return Response.json({ access_token: 'rotated-access', refresh_token: 'rotated-secret' });
        } else return new Response(null, { status: 400 });
      }

      assert.ok(form.get('grant_type') === 'authorization_code');

      if (blockToken) {
        request.signal.addEventListener('abort', tokenClosed, { once: true });
        tokenStarted();

        return new Promise<Response>((resolve) =>
          request.signal.addEventListener('abort', () => resolve(new Response(null)), {
            once: true
          })
        );
      }

      const claims = {
        iss: issuer,
        aud: 'client',
        sub: 'person',
        nonce,
        exp: Date.now() / 1000 + 3600,
        email: 'p@example.test'
      };
      const idToken = `header.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.signature`;

      return Response.json({
        id_token: idToken,
        access_token: 'access-secret',
        refresh_token: 'refresh-secret',
        expires_in: 3600,
        scope: 'chatgpt.tokens.use.direct'
      });
    }
  });

  assert.ok(server.port);
  issuer = server.url.origin;

  return {
    issuer,
    blockToken() {
      blockToken = true;
    },
    tokenRequest,
    tokenAbort,
    startRotation() {
      rotate = true;
    },
    refreshRequest,
    releaseRefresh,
    callback(url: string) {
      const authorization = new URL(url);

      nonce = authorization.searchParams.get('nonce')!;
      const redirect = new URL(authorization.searchParams.get('redirect_uri')!);

      redirect.searchParams.set('state', authorization.searchParams.get('state')!);
      redirect.searchParams.set('code', 'authorization-code');
      redirect.searchParams.set('client_id', 'client');

      return redirect;
    },
    close: () => server.stop(true)
  };
}

type Setup = Pick<test.server.Context, 'feature' | 'createTestResources' | 'assert'>;

/** Auth against a local OAuth peer, optionally reopened over a persisted account. */
async function openAuth(
  setup: Setup,
  options: {
    persisted?: object;
    manager?: (options: ConstructorParameters<typeof AuthManager>[0]) => AuthManager;
  } = {}
) {
  const resources = setup.createTestResources();
  const oauth = resources.manage(await peer(setup));

  resources.defer(() => oauth.releaseRefresh());
  const settings = { issuer: oauth.issuer, saveRefresh: async () => {} };
  const manager = options.manager?.(settings) ?? new AuthManager(settings);

  resources.defer(() => manager.dispose());
  const host = await setup.feature(
    Auth.layer.pipe(
      Layer.provide(
        Layer.succeed(ChatGptSession, { manager, issuer: oauth.issuer, hostId: 'test' })
      )
    )
  );

  if (options.persisted) {
    host.context.db.orm
      .insert(preferences)
      .values({
        scope: 'private.chatgpt',
        key: 'account',
        value: JSON.stringify(options.persisted)
      })
      .run();
    await host.reopen();
  }

  const storedToken = () =>
    JSON.parse(
      host.context.db.orm
        .select()
        .from(preferences)
        .all()
        .find((row) => row.key === 'account')!.value
    ).refreshToken;
  const auth = await host.use(Auth);
  /** Finish a sign-in through the peer's browser callback. */
  const signIn = async () => {
    const attempt = await auth.startSignIn({});
    const finishing = auth.finishSignIn({ attemptId: attempt.attemptId });
    const response = await fetch(oauth.callback(attempt.url));

    setup.assert.strictEqual(response.status, 200);
    await response.text();

    return finishing;
  };

  return { oauth, manager, host, auth, storedToken, signIn };
}

test.server.stable(
  'successful OAuth finish persists only a public-safe account and changes generation on repeated sign-in',
  async ({ feature, createTestResources, assert, expect }) => {
    const { auth, storedToken, signIn } = await openAuth({ feature, createTestResources, assert });
    const initial = await auth.credentialGeneration();

    expect(await signIn()).toStrictEqual({
      signedIn: true,
      email: 'p@example.test',
      sharing: true
    });
    expect(await auth.publicAccount()).toStrictEqual({
      subject: 'person',
      email: 'p@example.test',
      sharing: true
    });
    const first = await auth.credentialGeneration();

    expect(first).not.toStrictEqual(initial);
    await signIn();
    expect(await auth.credentialGeneration()).not.toStrictEqual(first);
    expect(storedToken()).toBe('refresh-secret');
    expect(JSON.stringify(await auth.publicAccount())).not.toContain('secret');
  }
);

test.server.stable(
  'failed OAuth persistence restores the previous account and session',
  async ({ feature, createTestResources, assert, expect }) => {
    const { auth, host, manager, storedToken, signIn } = await openAuth(
      { feature, createTestResources, assert },
      {
        persisted: { subject: 'old', clientId: 'client', refreshToken: 'old-secret', sharing: true }
      }
    );

    host.context.db.orm.run(
      sql`CREATE TRIGGER reject_auth_save BEFORE UPDATE ON preferences WHEN OLD.scope = 'private.chatgpt' AND OLD.key = 'account' BEGIN SELECT RAISE(ABORT, 'rejected'); END`
    );
    await expect(signIn()).rejects.toBeDefined();
    expect((await auth.publicAccount())?.subject).toBe('old');
    expect(storedToken()).toBe('old-secret');
    // A restored session attempts refresh rather than reporting a signed-out session.
    const failure = await manager.token().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(Error);
    expect((failure as Error).message).not.toBe('ChatGPT is not signed in');
  }
);

test.server.stable(
  'refresh rotation settling during OAuth finish survives the sign-in commit',
  async ({ feature, createTestResources, assert, expect }) => {
    const replacement = Promise.withResolvers<void>();
    let rotate = (_account: Account, _token: string): Promise<void> => {
      throw new Error('not initialized');
    };

    class ObservedAuthManager extends AuthManager {
      override replace(account: Account, seed?: AccessSeed) {
        if (seed) replacement.resolve();

        return super.replace(account, seed);
      }
    }

    const { auth, oauth, manager, storedToken, signIn } = await openAuth(
      { feature, createTestResources, assert },
      {
        persisted: {
          subject: 'person',
          clientId: 'client',
          refreshToken: 'refresh-secret',
          sharing: true,
          email: 'p@example.test'
        },
        manager: (options) =>
          new ObservedAuthManager({
            ...options,
            saveRefresh: (account, token) => rotate(account as Account, token)
          })
      }
    );

    rotate = (account, token) => auth.rotateRefreshToken({ previous: account, token });
    oauth.startRotation();
    const refresh = manager.token().catch(() => undefined);

    await oauth.refreshRequest;
    const finishing = signIn();

    await replacement.promise;
    oauth.releaseRefresh();
    await refresh;
    await finishing;
    expect(storedToken()).toBe('rotated-secret');
  }
);

test.server.stable(
  'interrupting finish aborts the token HTTP request and closes the listener',
  async ({ feature, createTestResources, assert, expect }) => {
    const { host, oauth } = await openAuth({ feature, createTestResources, assert });

    oauth.blockToken();
    const callback = await host.run(
      Effect.gen(function* () {
        const auth = yield* Auth;
        const attempt = yield* auth.startSignIn({});
        const callback = oauth.callback(attempt.url);
        const finishing = yield* Effect.forkChild(
          auth.finishSignIn({ attemptId: attempt.attemptId })
        );

        yield* Effect.promise(async () => (await fetch(callback)).text());
        yield* Effect.promise(() => oauth.tokenRequest);
        yield* Fiber.interrupt(finishing);

        return callback;
      })
    );

    await oauth.tokenAbort;
    await expect(fetch(callback)).rejects.toThrow();
  }
);
