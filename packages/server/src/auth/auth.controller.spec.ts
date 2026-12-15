import { createTestApp } from '@study/server/testing';
import { expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { Agent, AgentRunner } from '#core/ai';

class Greeting extends Agent<string, { message: string }> {
  readonly name = 'test-greeting';
  readonly tier = 'tiny' as const;
  readonly input = z.string();
  override readonly output = z.object({ message: z.string() });

  instructions() {
    return 'Give a short greeting.';
  }

  prompt(input: string) {
    return input;
  }
}

test.each(['groq', 'nvidia', 'alibaba'])(
  'stores and removes %s credentials without exposing secrets',
  async (provider) => {
    await using app = await createTestApp();
    const { client } = app;

    expect(await client.auth.status({})).toStrictEqual({
      signedIn: false,
      email: null,
      sharing: false
    });
    await expect(client.auth.saveApiKey({ provider, apiKey: ' ' })).rejects.toMatchObject({
      kind: 'invalid_input'
    });
    await expect(
      client.auth.saveApiKey({ provider: 'unknown', apiKey: 'secret' })
    ).rejects.toMatchObject({ kind: 'invalid_input', message: 'Unknown AI provider' });
    await client.auth.saveApiKey({ provider, apiKey: 'secret' });
    const providers = await client.auth.providers({});

    expect(providers.find((entry) => entry.id === provider)?.configured).toBe(true);
    expect(JSON.stringify(providers)).not.toContain('secret');
    await client.auth.saveApiKey({ provider, apiKey: null });
    expect(await client.auth.providers({})).toContainEqual(
      expect.objectContaining({ id: provider, configured: false })
    );
  }
);

test('disconnecting from sign-in aborts the exchange and closes the callback listener', async () => {
  const exchange = Promise.withResolvers<AbortSignal>();
  const response = Promise.withResolvers<Response>();
  const client = new AbortController();
  await using app = await createTestApp({
    modelUpdateNotices: false,
    fetch: (url, options) => {
      if (!String(url).endsWith('/oauth/token')) return Promise.resolve(Response.json({}));

      exchange.resolve(options?.signal ?? new AbortController().signal);

      return response.promise;
    }
  });
  const attempt = await app.client.auth.startSignIn({});
  const authorize = new URL(attempt.url);
  const callback = new URL(authorize.searchParams.get('redirect_uri')!);

  callback.search = new URLSearchParams({
    state: authorize.searchParams.get('state')!,
    code: 'granted',
    client_id: 'issued'
  }).toString();
  expect((await fetch(callback)).status).toBe(200);
  const finish = app.client.auth
    .finishSignIn({ attemptId: attempt.attemptId }, { signal: client.signal })
    .catch((error: unknown) => error);

  try {
    const signal = await exchange.promise;

    client.abort();
    expect(await finish).toBeInstanceOf(Error);
    await expect.poll(() => signal.aborted).toBe(true);
    // The provider may return valid credentials after the request has been cancelled.
    const claims = {
      iss: authorize.origin,
      aud: ['issued'],
      sub: 'student',
      nonce: authorize.searchParams.get('nonce'),
      exp: Math.floor(Date.now() / 1000) + 60
    };
    const payload = new TextEncoder()
      .encode(JSON.stringify(claims))
      .toBase64({ alphabet: 'base64url', omitPadding: true });

    response.resolve(
      Response.json({
        id_token: `part.${payload}.part`,
        access_token: 'access',
        refresh_token: 'refresh',
        scope: 'chatgpt.tokens.use.direct'
      })
    );
    await expect
      .poll(() =>
        fetch(callback).then(
          () => false,
          () => true
        )
      )
      .toBe(true);
    expect(await app.client.auth.status({})).toMatchObject({ signedIn: false });

    const next = await app.client.auth.startSignIn({});

    expect(next.attemptId).not.toBe(attempt.attemptId);
    await app.client.auth.cancelSignIn({ attemptId: next.attemptId });
  } finally {
    client.abort();
    response.resolve(new Response(null, { status: 401 }));
  }
});

test.each([
  {
    provider: 'huggingface',
    authorize: 'https://huggingface.co/oauth/authorize',
    token: 'https://huggingface.co/oauth/token',
    router: 'https://router.huggingface.co/v1/chat/completions',
    model: 'Qwen/Qwen4-35B-A3B:venice',
    redirect: 'redirect_uri',
    grant: { access_token: 'fixture-grant', expires_in: 3600, scope: 'inference-api' }
  },
  {
    provider: 'openrouter-signin',
    authorize: 'https://openrouter.ai/auth',
    token: 'https://openrouter.ai/api/v1/auth/keys',
    router: 'https://openrouter.ai/api/v1/chat/completions',
    model: 'meta/muse-ember-1.1:free',
    redirect: 'callback_url',
    grant: { key: 'fixture-grant', user_id: 'learner' }
  }
] as const)(
  '$provider consent survives restart and signs model requests with the user grant',
  async (fixture) => {
    let challenge = '';
    await using app = await createTestApp({
      modelUpdateNotices: false,
      fetch: async (url, init) => {
        switch (String(url)) {
          case fixture.token: {
            const body = String(init?.body);
            const form = body.startsWith('{')
              ? new URLSearchParams(JSON.parse(body))
              : new URLSearchParams(body);

            expect(form.get('code')).toBe('granted');
            expect(
              new Bun.CryptoHasher('sha256').update(form.get('code_verifier')!).digest('base64url')
            ).toBe(challenge);

            return Response.json(fixture.grant);
          }
          case 'https://huggingface.co/oauth/userinfo':
            expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture-grant');

            return Response.json({ sub: 'account', preferred_username: 'learner' });
          case fixture.router:
            expect(new Headers(init?.headers).get('authorization')).toBe('Bearer fixture-grant');
            expect(JSON.parse(String(init?.body)).model).toBe(fixture.model);

            return Response.json({
              id: 'response',
              created: 1,
              model: 'qwen',
              choices: [
                {
                  index: 0,
                  message: { role: 'assistant', content: '{"message":"hello"}' },
                  finish_reason: 'stop'
                }
              ]
            });
          default:
            return new Response(null, { status: 404 });
        }
      }
    });
    const attempt = await app.client.auth.startSignIn({ provider: fixture.provider });
    const authorization = new URL(attempt.url);

    expect(authorization.origin + authorization.pathname).toBe(fixture.authorize);
    challenge = authorization.searchParams.get('code_challenge')!;
    const callback = new URL(authorization.searchParams.get(fixture.redirect)!);

    const state = authorization.searchParams.get('state');

    if (state) callback.searchParams.set('state', state);

    callback.searchParams.set('code', 'granted');
    expect((await fetch(callback)).status).toBe(200);
    const status = await app.client.auth.finishSignIn({ attemptId: attempt.attemptId });

    expect(status).toMatchObject({
      provider: fixture.provider,
      signedIn: true,
      email: null,
      sharing: true
    });
    await using reopened = await app.reopen();

    expect(await reopened.client.auth.status({})).toEqual(status);

    const runner = reopened.get(AgentRunner);

    expect(await runner.runAgent(new Greeting(), 'greet me')).toEqual({ message: 'hello' });
    await reopened.client.auth.signOut({});
    expect(await reopened.client.auth.status({})).toMatchObject({ signedIn: false });
  }
);

test.each([
  {
    provider: 'nvidia',
    model: 'nvidia/nemotron-3-ultra-550b-a55b',
    endpoint: 'https://integrate.api.nvidia.com/v1/chat/completions'
  },
  {
    provider: 'alibaba',
    model: 'qwen4-35b-a3b',
    endpoint: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1/chat/completions'
  }
])(
  '$provider key routes only the selected tier after restart',
  async ({ provider, model, endpoint }) => {
    const authorizations: string[] = [];
    await using app = await createTestApp({
      modelUpdateNotices: false,
      fetch: async (url, init) => {
        if (String(url) === 'https://models.dev/api.json')
          return Response.json({
            [provider]: {
              models: {
                [model]: {
                  id: model,
                  name: model,
                  release_date: '2026-10-01',
                  tool_call: true,
                  structured_output: true,
                  modalities: { output: ['text'] },
                  cost: { output: 1 }
                }
              }
            }
          });

        expect(String(url)).toBe(endpoint);
        expect(JSON.parse(String(init?.body)).model).toBe(model);
        authorizations.push(new Headers(init?.headers).get('authorization') ?? '');

        return Response.json({
          id: 'answer',
          created: 1,
          model,
          choices: [
            {
              index: 0,
              message: { role: 'assistant', content: '{"message":"hello"}' },
              finish_reason: 'stop'
            }
          ]
        });
      }
    });
    const { client } = app;

    await client.auth.saveApiKey({ provider, apiKey: 'fixture-key' });
    await expect(
      app.get(AgentRunner).runAgent(new Greeting(), 'before selection')
    ).rejects.toMatchObject({ kind: 'auth' });
    await client.settings.refreshModelCatalog({});
    await client.settings.saveModelTier({ tier: 'tiny', setup: { provider, model } });
    await using reopened = await app.reopen();
    const run = () => reopened.get(AgentRunner).runAgent(new Greeting(), 'hello');

    expect(await run()).toEqual({ message: 'hello' });
    await reopened.client.auth.saveApiKey({ provider, apiKey: 'replacement' });
    expect(await run()).toEqual({ message: 'hello' });
    await reopened.client.auth.saveApiKey({ provider, apiKey: null });
    await expect(run()).rejects.toMatchObject({ kind: 'auth' });
    expect(authorizations).toEqual(['Bearer fixture-key', 'Bearer replacement']);
  }
);
