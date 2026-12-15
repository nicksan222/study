import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { Clock } from '../../../clock/clock.service.ts';
import { HttpFetch } from '../../../http/http-fetch.service.ts';
import { AI_CREDENTIALS } from '../../ai.tokens.ts';
import { ModelPolicyService } from '../../model-policy.service.ts';
import { ChatGptCatalog } from './chatgpt-catalog.service.ts';
import { ChatGptSession } from './chatgpt-session.service.ts';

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
      ModelPolicyService,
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
