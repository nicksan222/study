import { expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';

test('procedures report status and configured providers without secrets', async () => {
  await using app = await createTestApp();
  const { client } = app;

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
