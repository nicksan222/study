import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import { Test } from '@nestjs/testing';
import { describe, expect, test } from 'vite-plus/test';

import { AI_CREDENTIALS, signedOutCredentials } from './ai.tokens.ts';
import type { Account, AiCredentials } from './ai.tokens.ts';
import { RequiresAccount, RequiresAccountGuard } from './requires-account.guard.ts';

const account: Account = {
  subject: 'user',
  clientId: 'client',
  email: 'learner@example.com',
  sharing: true,
  refreshToken: 'refresh'
};

class ModelProcedure {
  @RequiresAccount()
  protectedCall() {}
}

const modelContext = new ExecutionContextHost(
  [],
  ModelProcedure,
  ModelProcedure.prototype.protectedCall
);

async function guard(credentials?: AiCredentials): Promise<RequiresAccountGuard> {
  const module = await Test.createTestingModule({
    providers: [
      RequiresAccountGuard,
      ...(credentials ? [{ provide: AI_CREDENTIALS, useValue: credentials }] : [])
    ]
  }).compile();

  return module.get(RequiresAccountGuard);
}

const signedIn = (value: Account): AiCredentials => ({
  ...signedOutCredentials,
  account: () => Promise.resolve(value)
});

describe('RequiresAccountGuard', () => {
  test.each([
    ['no credential owner', undefined, 'Sign in to ChatGPT to continue'],
    ['a signed-out user', signedOutCredentials, 'Sign in to ChatGPT to continue'],
    [
      'an account without a refresh token',
      signedIn({ ...account, refreshToken: null }),
      'Sign in to ChatGPT to continue'
    ],
    [
      'an account that has not allowed plan use',
      signedIn({ ...account, sharing: false }),
      'Allow Study to use your ChatGPT plan'
    ]
  ])('refuses %s', async (_case, credentials, message) => {
    await expect((await guard(credentials)).canActivate(modelContext)).rejects.toMatchObject({
      kind: 'auth',
      message
    });
  });

  test('admits a signed-in account that shares its plan', async () => {
    await expect((await guard(signedIn(account))).canActivate(modelContext)).resolves.toBe(true);
  });
});
