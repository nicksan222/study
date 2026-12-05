import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { Clock } from '../../../clock/clock.service.ts';
import { HttpFetch } from '../../../http/http-fetch.service.ts';
import { AI_CREDENTIALS, defaultPreferences } from '../../ai.tokens.ts';
import { ChatGptCatalog } from './chatgpt-catalog.service.ts';
import { ChatGptLanguageModel } from './chatgpt-model.ts';
import { ChatGptSession } from './chatgpt-session.service.ts';
import { ChatGptSignIn } from './chatgpt-signin.ts';

test('finishes the issued OAuth callback with the matching client and nonce', async () => {
  const flow = ChatGptSignIn.start({
    issuer: 'https://auth.example',
    hostId: 'study',
    now: () => 1000,
    fetch: async (_url, init) => {
      const form = new URLSearchParams(String(init?.body));

      expect(form.get('code')).toBe('granted');
      expect(form.get('client_id')).toBe('issued');
      const claims = {
        iss: 'https://auth.example',
        aud: ['issued'],
        sub: 'student',
        nonce: new URL(flow.url).searchParams.get('nonce'),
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
    }
  });

  onTestFinished(() => flow.dispose());
  const authorize = new URL(flow.url);
  const callback = new URL(authorize.searchParams.get('redirect_uri')!);

  callback.search = new URLSearchParams({
    state: authorize.searchParams.get('state')!,
    code: 'granted',
    client_id: 'issued'
  }).toString();
  expect((await fetch(callback)).status).toBe(200);
  await expect(flow.finish(10_000)).resolves.toMatchObject({
    account: { subject: 'student', clientId: 'issued', refreshToken: 'refresh', sharing: true },
    accessToken: 'access',
    expiresIn: 3600
  });
});

test('refreshes a refused catalog token, retries transient failure and caches permitted models', async () => {
  let renewals = 0;
  const authorizations: (string | null)[] = [];
  const http: HttpFetch = {
    fetch: async (url, init) => {
      if (String(url).endsWith('/oauth/token'))
        return Response.json({ access_token: 'access-' + ++renewals, expires_in: 3600 });

      authorizations.push(new Headers(init?.headers).get('authorization'));

      if (authorizations.length === 1) return new Response(null, { status: 401 });

      if (authorizations.length === 2) return new Response(null, { status: 503 });

      return Response.json({
        models: [
          { slug: 'gpt-6-sol', visibility: 'list' },
          { slug: 'gpt-6-astra', visibility: 'list' },
          { slug: 'hidden', visibility: 'hide' }
        ]
      });
    }
  };
  const module = await Test.createTestingModule({
    providers: [
      ChatGptCatalog,
      ChatGptSession,
      Clock,
      { provide: HttpFetch, useValue: http },
      {
        provide: AI_CREDENTIALS,
        useValue: {
          issuer: 'https://auth.example',
          account: async () => ({
            subject: 'student',
            clientId: 'issued',
            refreshToken: 'refresh',
            sharing: true
          }),
          saveRefresh: async () => {}
        }
      }
    ]
  }).compile();

  onTestFinished(() => module.close());
  const catalog = module.get(ChatGptCatalog);

  await expect(catalog.models()).resolves.toEqual(['gpt-6-sol']);
  await expect(catalog.models()).resolves.toEqual(['gpt-6-sol']);
  expect(authorizations).toEqual(['Bearer access-1', 'Bearer access-2', 'Bearer access-2']);
});

test('collects the response text, model identity and token counts from streamed events', async () => {
  const response = { id: 'response', created_at: 1, model: 'fixture' };
  const message = { type: 'message', id: 'message', role: 'assistant', content: [] };
  const events = [
    { type: 'response.created', response },
    {
      type: 'response.output_item.added',
      output_index: 0,
      item: { ...message, status: 'in_progress' }
    },
    ...['one', ' two'].map((delta) => ({
      type: 'response.output_text.delta',
      item_id: 'message',
      output_index: 0,
      content_index: 0,
      delta
    })),
    {
      type: 'response.output_item.done',
      output_index: 0,
      item: {
        ...message,
        status: 'completed',
        content: [{ type: 'output_text', text: 'one two', annotations: [] }]
      }
    },
    {
      type: 'response.completed',
      response: {
        ...response,
        status: 'completed',
        usage: { input_tokens: 3, output_tokens: 2, total_tokens: 5 }
      }
    }
  ];
  const model = new ChatGptLanguageModel(
    'medium',
    { token: async () => 'access', refused: () => {} },
    defaultPreferences,
    'https://api.example',
    async () =>
      new Response(events.map((event) => 'data: ' + JSON.stringify(event) + '\n\n').join(''), {
        headers: { 'content-type': 'text/event-stream' }
      })
  );
  const result = await model.doGenerate({
    prompt: [{ role: 'user', content: [{ type: 'text', text: 'count' }] }]
  });

  expect(result.content).toEqual([{ type: 'text', text: 'one two' }]);
  expect(result.response).toMatchObject({ id: 'response', modelId: 'fixture' });
  expect(result.usage).toMatchObject({ inputTokens: { total: 3 }, outputTokens: { total: 2 } });
});
