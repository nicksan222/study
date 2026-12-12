import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { Test } from '@nestjs/testing';
import { describe, expect, test } from 'vite-plus/test';

import { AI_CREDENTIALS, AI_PREFERENCES } from './ai.tokens.ts';
import type { ChatGptAccount, AiCredentials } from './ai.tokens.ts';
import { RequiresAccount, RequiresAccountGuard } from './requires-account.guard.ts';

@RequiresAccount()
class AccountAction {}

const context = new ExecutionContextHost([], AccountAction, () => undefined);

const account: ChatGptAccount = {
  subject: 'user',
  clientId: 'client',
  email: 'learner@example.com',
  sharing: true,
  refreshToken: 'refresh'
};

async function guard(credentials: AiCredentials): Promise<RequiresAccountGuard> {
  const module = await Test.createTestingModule({
    providers: [
      RequiresAccountGuard,
      { provide: AI_PREFERENCES, useValue: { selectedKey: () => undefined } },
      { provide: AI_CREDENTIALS, useValue: credentials }
    ]
  }).compile();

  return module.get(RequiresAccountGuard);
}

const credentialsFor = (value: ChatGptAccount | null): AiCredentials => ({
  issuer: 'https://auth.example',
  saveRefresh: async () => {},
  account: () => Promise.resolve(value)
});

describe('RequiresAccountGuard', () => {
  test.each([
    ['a signed-out user', credentialsFor(null), 'Sign in to ChatGPT to continue'],
    [
      'an account without a refresh token',
      credentialsFor({ ...account, refreshToken: null }),
      'Sign in to ChatGPT to continue'
    ],
    [
      'an account that has not allowed plan use',
      credentialsFor({ ...account, sharing: false }),
      'Allow Study to use your ChatGPT plan'
    ]
  ])('refuses %s', async (_case, credentials, message) => {
    await expect((await guard(credentials)).canActivate(context)).rejects.toMatchObject({
      kind: 'auth',
      message
    });
  });

  test('admits a signed-in account that shares its plan', async () => {
    await expect((await guard(credentialsFor(account))).canActivate(context)).resolves.toBe(true);
  });
});
