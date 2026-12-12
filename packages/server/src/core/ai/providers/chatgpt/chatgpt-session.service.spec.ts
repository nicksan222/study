import { Test } from '@nestjs/testing';
import { expect, onTestFinished, test } from 'vite-plus/test';

import { Clock } from '../../../clock/clock.service.ts';
import { HttpFetch } from '../../../http/http-fetch.service.ts';
import { AI_CREDENTIALS } from '../../ai.tokens.ts';
import type { AiCredentials, ChatGptAccount } from '../../ai.tokens.ts';
import { ChatGptSession } from './chatgpt-session.service.ts';

test('shares refreshes and persists credential rotation before returning the new access token', async () => {
  let account: ChatGptAccount = {
    subject: 'student',
    clientId: 'issued',
    refreshToken: 'initial',
    sharing: true
  };
  const tokens: (string | null)[] = [];
  const saving = Promise.withResolvers<void>();
  const allowSave = Promise.withResolvers<void>();
  const credentials: AiCredentials = {
    issuer: 'https://auth.example',
    account: async () => account,
    async saveRefresh(previous, refreshToken) {
      expect(previous.refreshToken).toBe('initial');
      saving.resolve();
      await allowSave.promise;
      account = { ...account, refreshToken };
    }
  };
  const request: HttpFetch['fetch'] = async (_url, init) => {
    tokens.push(new URLSearchParams(String(init?.body)).get('refresh_token'));

    return tokens.length === 1
      ? Response.json({ access_token: 'one', refresh_token: 'rotated', expires_in: 3600 })
      : Response.json({ access_token: 'two', expires_in: 3600 });
  };
  const module = await Test.createTestingModule({
    providers: [
      ChatGptSession,
      Clock,
      { provide: HttpFetch, useValue: { fetch: request } },
      { provide: AI_CREDENTIALS, useValue: credentials }
    ]
  }).compile();

  onTestFinished(() => module.close());
  const session = module.get(ChatGptSession);
  let returned = false;
  const first = session.token().then((token) => {
    returned = true;

    return token;
  });
  const concurrent = session.token();

  await saving.promise;
  expect(returned).toBe(false);
  expect(tokens).toEqual(['initial']);
  allowSave.resolve();
  await expect(Promise.all([first, concurrent])).resolves.toEqual(['one', 'one']);
  await expect(session.token()).resolves.toBe('one');

  session.refused('one');
  await expect(session.token()).resolves.toBe('two');
  expect(tokens).toEqual(['initial', 'rotated']);
});

test('does not request a token for a signed-in account that did not share its plan', async () => {
  const module = await Test.createTestingModule({
    providers: [
      ChatGptSession,
      Clock,
      {
        provide: HttpFetch,
        useValue: {
          fetch: () => {
            throw new Error('Unshared account must never make a request');
          }
        }
      },
      {
        provide: AI_CREDENTIALS,
        useValue: {
          issuer: 'https://auth.example',
          account: async () => ({
            subject: 'student',
            clientId: 'issued',
            refreshToken: 'saved',
            sharing: false
          }),
          saveRefresh: async () => {}
        } satisfies AiCredentials
      }
    ]
  }).compile();

  onTestFinished(() => module.close());

  await expect(module.get(ChatGptSession).token()).rejects.toMatchObject({
    kind: 'auth',
    message: 'ChatGPT plan is not shared'
  });
});
