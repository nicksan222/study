/**
 * ╭──────────────────────────────────────────────────────────────────────────────────────────╮
 * │ @file Exercises ChatGPT authentication over real server RPC, including loopback PKCE     │
 * │ callbacks, cancellation, and persistence across application reopen. It also covers       │
 * │ request serialization and durable credential rotation.                                   │
 * │                                                                                          │
 * │ Responsibilities:                                                                        │
 * │ - Asserts: ChatGPT sign-in opens a real loopback callback with PKCE and can be           │
 * │   cancelled; duplicate finish rejects while the admitted sign-in still awaits its        │
 * │   callback.                                                                              │
 * │                                                                                          │
 * │ Boundaries:                                                                              │
 * │ Uses #server/client/index, #server/runtime/index with real SQLite and application        │
 * │ resources; fixture cleanup closes owned resources.                                       │
 * ╰──────────────────────────────────────────────────────────────────────────────────────────╯
 */
import { Appearance, Language, LlmProvider, StudyRpc } from '@study/contracts';
import { test } from '@study/testing';
import { Effect, Fiber } from 'effect';

import { makeStudyClient } from '#server/client/index';
import { Auth } from '#server/features/auth/index';

type Rpc = test.server.Context['rpc'];

function callback(address: string) {
  const authorization = new URL(address);
  const url = new URL(authorization.searchParams.get('redirect_uri')!);

  url.searchParams.set('state', authorization.searchParams.get('state')!);

  return url;
}

async function listenerClosed({ expect }: Pick<test.server.Context, 'expect'>, url: URL) {
  await expect(
    Bun.connect({ hostname: url.hostname, port: Number(url.port), socket: { data() {} } })
  ).rejects.toSatisfy(
    (error: unknown) => error instanceof Error && 'code' in error && error.code === 'ECONNREFUSED'
  );
}

/** The in-process finish is admitted before any later HTTP request reaches the service. */
function admittedFinish(rpc: Rpc, attemptId: string) {
  return rpc.app.nativeRuntime
    .runPromise(Auth.use((auth) => Effect.flip(auth.finishSignIn({ attemptId }))))
    .then((error) => error.kind);
}

function failure(rpc: Rpc, call: Effect.Effect<unknown, unknown, never>) {
  return rpc.runPromise(Effect.flip(call));
}

test.server.stable(
  'ChatGPT sign-in opens a real loopback callback with PKCE and can be cancelled',
  async ({ rpc, expect }) => {
    const { client } = rpc;
    const attempt = await rpc.runPromise(client['auth.startSignIn']({}));
    const url = new URL(attempt.url);

    expect(url.origin + url.pathname).toBe('https://auth.openai.com/api/accounts/authorize');
    expect(attempt.attemptId).toBeTruthy();
    expect(url.searchParams.get('code_challenge_method')).toBe('S256');

    for (const key of ['state', 'nonce', 'code_challenge'])
      expect(url.searchParams.get(key)!).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const redirect = callback(attempt.url);

    expect(redirect.hostname).toBe('127.0.0.1');
    expect((await fetch(new URL('/unknown', redirect))).status).toBe(404);
    expect(await rpc.runPromise(client['auth.publicAccount']({}))).toBeUndefined();
    expect(
      await rpc.runPromise(client['auth.cancelSignIn']({ attemptId: attempt.attemptId }))
    ).toBe(true);
    await listenerClosed({ expect }, redirect);
    expect(await rpc.runPromise(client['auth.status']({}))).toStrictEqual({
      signedIn: false,
      email: null,
      sharing: false
    });
  }
);

test.server.stable(
  'duplicate finish rejects while the admitted sign-in still awaits its callback',
  async ({ rpc, expect }) => {
    const { client } = rpc;
    const attempt = await rpc.runPromise(client['auth.startSignIn']({}));
    const first = admittedFinish(rpc, attempt.attemptId);

    expect(
      await failure(rpc, client['auth.finishSignIn']({ attemptId: attempt.attemptId }))
    ).toMatchObject({ kind: 'invalid_input' });
    const redirect = callback(attempt.url);

    expect((await fetch(new URL('/unknown', redirect))).status).toBe(404);
    redirect.searchParams.set('error', 'access_denied');
    expect((await fetch(redirect)).status).toBe(400);
    expect(await first).toBeTruthy();
    await listenerClosed({ expect }, redirect);
    expect(await rpc.runPromise(client['auth.publicAccount']({}))).toBeUndefined();
  }
);

test.server.stable(
  'cancel rejects a pending finish and cannot leave credentials behind',
  async ({ rpc, expect }) => {
    const { client } = rpc;
    const attempt = await rpc.runPromise(client['auth.startSignIn']({}));
    const pending = admittedFinish(rpc, attempt.attemptId);
    const cancel = () =>
      rpc.runPromise(client['auth.cancelSignIn']({ attemptId: attempt.attemptId }));

    expect(await cancel()).toBe(true);
    expect(await pending).toBe('cancelled');
    expect(await cancel()).toBe(false);
    await listenerClosed({ expect }, callback(attempt.url));
    await rpc.reopen();
    expect(await rpc.runPromise(rpc.client['auth.publicAccount']({}))).toBeUndefined();
  }
);

test.server.stable(
  'interrupting an HTTP finish closes its callback listener',
  async ({ rpc, withinTestDeadline, expect }) => {
    const { client } = rpc;

    await rpc.runPromise(
      Effect.gen(function* () {
        const attempt = yield* client['auth.startSignIn']({});
        const pending = yield* Effect.forkChild(
          client['auth.finishSignIn']({ attemptId: attempt.attemptId })
        );

        // The HTTP finish exposes no admission signal; the duplicate below proves admission.
        yield* Effect.sleep('100 millis');
        expect(
          yield* Effect.flip(client['auth.finishSignIn']({ attemptId: attempt.attemptId }))
        ).toMatchObject({ kind: 'invalid_input' });
        const redirect = callback(attempt.url);
        const accepted = Promise.withResolvers<void>();
        const closed = Promise.withResolvers<void>();
        const socket = yield* Effect.promise(() =>
          Bun.connect({
            hostname: redirect.hostname,
            port: Number(redirect.port),
            socket: {
              open(connection) {
                connection.write('GET /unknown HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n');
              },
              data: () => accepted.resolve(),
              close: () => closed.resolve()
            }
          })
        );

        // A response proves this same keep-alive connection was accepted before cancellation.
        yield* Effect.promise(() => withinTestDeadline(accepted.promise));
        socket.write('GET /auth/callback HTTP/1.1\r\nHost: 127.0.0.1\r\n');
        yield* Fiber.interrupt(pending);
        yield* Effect.promise(() => withinTestDeadline(closed.promise));
        socket.end();
        yield* Effect.promise(() => listenerClosed({ expect }, redirect));
        expect(yield* client['auth.publicAccount']({})).toBeUndefined();
      })
    );
    await rpc.reopen();
  }
);

test.server.stable(
  'stale attempt IDs cannot finish or cancel a replacement sign-in',
  async ({ rpc, expect }) => {
    const { client } = rpc;
    const old = await rpc.runPromise(client['auth.startSignIn']({}));
    const current = await rpc.runPromise(client['auth.startSignIn']({ reconsent: true }));

    expect(current.attemptId).not.toBe(old.attemptId);
    expect(new URL(current.url).searchParams.get('force_reconsent')).toBe('true');
    await listenerClosed({ expect }, callback(old.url));
    expect(
      await failure(rpc, client['auth.finishSignIn']({ attemptId: old.attemptId }))
    ).toMatchObject({ kind: 'invalid_input' });
    expect(await rpc.runPromise(client['auth.cancelSignIn']({ attemptId: old.attemptId }))).toBe(
      false
    );
    expect((await fetch(new URL('/unknown', callback(current.url)))).status).toBe(404);
    expect(
      await rpc.runPromise(client['auth.cancelSignIn']({ attemptId: current.attemptId }))
    ).toBe(true);
    await listenerClosed({ expect }, callback(current.url));
    expect(await rpc.runPromise(client['auth.publicAccount']({}))).toBeUndefined();
  }
);

test.server.stable(
  'a mismatched callback state rejects sign-in without saving an account',
  async ({ rpc, expect }) => {
    const { client } = rpc;
    const attempt = await rpc.runPromise(client['auth.startSignIn']({}));
    const pending = failure(rpc, client['auth.finishSignIn']({ attemptId: attempt.attemptId }));
    const redirect = callback(attempt.url);

    redirect.searchParams.set('state', 'incorrect-state');
    expect((await fetch(redirect)).status).toBe(400);
    expect(await pending).toBeTruthy();
    await listenerClosed({ expect }, redirect);
    await rpc.reopen();
    expect(await rpc.runPromise(rpc.client['auth.publicAccount']({}))).toBeUndefined();
  }
);

test.server.stable(
  'sign-out cancels admission and preserves default and saved preferences across reopen',
  async ({ rpc, expect }) => {
    const call = <A>(read: (client: Rpc['client']) => Effect.Effect<A, unknown, never>) =>
      rpc.runPromise(read(rpc.client));
    const defaultSettings = {
      language: Language.ENGLISH,
      appearance: Appearance.DARK,
      zoomPercent: 100,
      onboarded: false
    };

    expect(await call((client) => client['auth.status']({}))).toStrictEqual({
      signedIn: false,
      email: null,
      sharing: false
    });
    const llm = await call((client) => client['settings.llmSettings']({}));

    for (const tier of [llm.tiny, llm.medium, llm.smart])
      expect(tier).toMatchObject({ provider: LlmProvider.CHAT_GPT, model: undefined });

    await call((client) => client['auth.signOut']({}));
    await rpc.reopen();
    expect(await call((client) => client['settings.appSettings']({}))).toStrictEqual(
      defaultSettings
    );
    expect(await call((client) => client['settings.llmSettings']({}))).toStrictEqual(llm);
    expect((await call((client) => client['settings.reviewSettings']({}))).newCardsPerDay).toBe(20);
    expect((await call((client) => client['settings.materialSettings']({}))).sift).toBe(true);
    const saved = {
      language: Language.ITALIAN,
      appearance: Appearance.LIGHT,
      zoomPercent: 125,
      onboarded: true
    };

    await call((client) => client['settings.saveAppSettings'](saved));
    await call((client) => client['settings.saveReviewSettings']({ newCardsPerDay: 35 }));
    await call((client) => client['settings.saveMaterialSettings']({ sift: false }));
    const project = await call((client) => client['projects.createProject']({ name: 'Physics' }));
    const attempt = await call((client) => client['auth.startSignIn']({}));
    const pending = admittedFinish(rpc, attempt.attemptId);

    await call((client) => client['auth.signOut']({}));
    expect(await pending).toBe('cancelled');
    await listenerClosed({ expect }, callback(attempt.url));
    await rpc.reopen();
    expect(await call((client) => client['auth.publicAccount']({}))).toBeUndefined();
    expect((await call((client) => client['projects.projects']({ limit: 20 }))).items[0]?.id).toBe(
      project.id
    );
    expect(await call((client) => client['settings.appSettings']({}))).toStrictEqual(saved);
    expect((await call((client) => client['settings.reviewSettings']({}))).newCardsPerDay).toBe(35);
    expect((await call((client) => client['settings.materialSettings']({}))).sift).toBe(false);
  }
);

test.server.stable(
  'application shutdown closes an unfinished sign-in callback',
  async ({ rpc, expect }) => {
    const attempt = await rpc.runPromise(rpc.client['auth.startSignIn']({}));

    await rpc.app.close();
    await rpc.close();
    await listenerClosed({ expect }, callback(attempt.url));
  }
);

test.server.stable(
  'ChatGPT host identity is valid, distinct, and survives server restart',
  async ({ rpc, createServerFixture, expect }) => {
    const hostId = (baseUrl: string) =>
      Effect.runPromise(
        Effect.scoped(
          Effect.gen(function* () {
            const client = yield* makeStudyClient(StudyRpc, { baseUrl });
            const attempt = yield* client['auth.startSignIn']({});

            yield* client['auth.cancelSignIn']({ attemptId: attempt.attemptId });

            return new URL(attempt.url).searchParams.get('ext_agent_host_id');
          })
        )
      );
    const first = await hostId(rpc.url);

    expect(first).toMatch(
      /^urn:uuid:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
    );
    expect(await hostId(rpc.url)).toBe(first);
    await rpc.reopen();
    expect(await hostId(rpc.url)).toBe(first);
    // One application owns ChatGPT auth at a time.
    await rpc.app.close();
    await rpc.close();
    await using other = await createServerFixture();

    expect(await hostId((await other.openRpc()).server.url)).not.toBe(first);
  }
);
