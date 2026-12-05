import { expect, test } from 'vite-plus/test';

import { signInAttemptSchema } from './sign-in.entity.ts';

test('a sign-in attempt carries a browser URL and an issued UUID', () => {
  const attempt = {
    url: 'https://auth.openai.com/api/accounts/authorize?state=pending',
    attemptId: 'b1377659-fcbd-463d-9fe5-7db4cebe9e14'
  };

  expect(signInAttemptSchema.parse(attempt)).toStrictEqual(attempt);
  expect(signInAttemptSchema.safeParse({ ...attempt, url: '/auth/callback' }).success).toBe(false);
  expect(signInAttemptSchema.safeParse({ ...attempt, attemptId: 'pending' }).success).toBe(false);
});
