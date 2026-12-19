import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { HttpFetch } from '#core/http';

import { BunAiModule } from '../../bun/index.ts';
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
