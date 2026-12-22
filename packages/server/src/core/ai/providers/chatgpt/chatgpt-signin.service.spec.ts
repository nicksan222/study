import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { HttpFetch } from '#core/http';

import { BunAiModule } from '../../bun/index.ts';
import { WebAiModule } from '../../web/index.ts';
import { ChatGptSignInService } from './chatgpt-signin.service.ts';

test.each([true, false])('checks the issued OAuth nonce (matches: %s)', async (matches) => {
  let nonce: string | null = null;
  const request: HttpFetch['fetch'] = async (_url, init) => {
    const form = new URLSearchParams(String(init?.body));

    expect(form.get('code')).toBe('granted');
    expect(form.get('client_id')).toBe('issued');
    const claims = {
      iss: 'https://auth.example',
      aud: ['issued'],
      sub: 'student',
      nonce: matches ? nonce : 'different nonce',
      exp: 60
    };
    const payload = new TextEncoder()
      .encode(JSON.stringify(claims))
      .toBase64({ alphabet: 'base64url', omitPadding: true });

    return Response.json({
      id_token: 'part.' + payload + '.part',
      access_token: 'access',
      refresh_token: 'refresh',
      scope: 'chatgpt.tokens.use.direct'
    });
  };
  const module = await Test.createTestingModule({
    imports: [BunAiModule],
    providers: [ChatGptSignInService, { provide: HttpFetch, useValue: { fetch: request } }]
  }).compile();

  onTestFinished(() => module.close());
  const flow = module.get(ChatGptSignInService).start({
    issuer: 'https://auth.example',
    hostId: 'study',
    now: () => 1000
  });

  onTestFinished(() => flow.dispose());
  const authorize = new URL(flow.url);

  nonce = authorize.searchParams.get('nonce');
  const callback = new URL(authorize.searchParams.get('redirect_uri')!);

  callback.search = new URLSearchParams({
    state: authorize.searchParams.get('state')!,
    code: 'granted',
    client_id: 'issued'
  }).toString();
  expect((await fetch(callback)).status).toBe(200);
  const result = flow.finish(10_000);

  if (matches) {
    await expect(result).resolves.toMatchObject({
      account: { subject: 'student', clientId: 'issued', refreshToken: 'refresh', sharing: true },
      accessToken: 'access',
      expiresIn: 3600
    });
  } else {
    await expect(result).rejects.toThrow('Invalid ID token claims');
  }
});

const page = 'https://study.example/app/auth/callback.html';

async function signIns(host: typeof BunAiModule | typeof WebAiModule, fetch: HttpFetch['fetch']) {
  // The page or worker address a browser gives the server.
  Object.defineProperty(globalThis, 'location', {
    configurable: true,
    value: { origin: 'https://study.example' }
  });
  onTestFinished(() => void Reflect.deleteProperty(globalThis, 'location'));
  const module = await Test.createTestingModule({
    imports: [host],
    providers: [ChatGptSignInService, { provide: HttpFetch, useValue: { fetch } }]
  }).compile();

  onTestFinished(() => module.close());

  return module.get(ChatGptSignInService);
}

const unexpected: HttpFetch['fetch'] = () => Promise.reject(new Error('Unexpected request'));

const hosted = { issuer: 'https://auth.example', hostId: 'study' };

test('a server in the browser finishes a sign-in that returned to its own page', async () => {
  const requests: string[] = [];
  const service = await signIns(WebAiModule, async (url) => {
    requests.push(String(url));

    return Response.json({ key: 'granted key', user_id: 'student' });
  });
  const flow = service.start({ ...hosted, provider: 'openrouter-signin', callbackUrl: page });

  onTestFinished(() => flow.dispose());
  const callback = new URL(new URL(flow.url).searchParams.get('callback_url')!);

  expect(callback.origin + callback.pathname).toBe(page);
  expect(service.deliver(new URLSearchParams({ state: 'another', code: 'stolen' }))).toBe(false);
  callback.searchParams.set('code', 'granted');
  expect(service.deliver(callback.searchParams)).toBe(true);
  await expect(flow.finish(10_000)).resolves.toMatchObject({ accessToken: 'granted key' });
  expect(requests).toStrictEqual(['https://openrouter.ai/api/v1/auth/keys']);
});

test.each([
  ['another site', WebAiModule, 'https://attacker.example/app/auth/callback.html'],
  ['loopback, which a browser cannot serve', WebAiModule, 'http://127.0.0.1/auth/callback'],
  ['a hosted page the server does not run in', BunAiModule, page]
])('refuses a sign-in that returns to %s', async (_name, host, callbackUrl) => {
  const service = await signIns(host, unexpected);

  expect(() => service.start({ ...hosted, provider: 'openrouter-signin', callbackUrl })).toThrow(
    expect.objectContaining({ kind: 'invalid_input' })
  );
});

test('ChatGPT sign-in is unsupported on a hosted page', async () => {
  const service = await signIns(WebAiModule, unexpected);

  expect(() => service.start({ ...hosted, callbackUrl: page })).toThrow(
    expect.objectContaining({ kind: 'unsupported' })
  );
});
