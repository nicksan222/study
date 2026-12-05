import { expect, test } from 'vite-plus/test';

import { createTestApp } from '../../test/testing/create-test-app.ts';

test('the callback returns an HTML page and accepts only the pending sign-in state', async () => {
  await using app = await createTestApp();
  const callback = new URL('/auth/callback', app.url);
  const attempt = await app.client.auth.startSignIn({ callbackUrl: callback.href });
  const state = new URL(attempt.url).searchParams.get('state')!;

  callback.searchParams.set('state', 'unrelated');
  callback.searchParams.append('state', state);
  callback.searchParams.set('code', 'provider-code');
  const rejected = await fetch(callback);

  expect(rejected.status).toBe(400);
  expect(rejected.headers.get('content-type')).toBe('text/html; charset=utf-8');
  expect(rejected.headers.get('cache-control')).toBe('no-store');
  expect(rejected.headers.get('referrer-policy')).toBe('no-referrer');
  const failure = await rejected.text();

  callback.searchParams.set('state', state);
  callback.searchParams.append('state', 'unrelated');
  const accepted = await fetch(callback);

  expect(accepted.status).toBe(200);
  expect(accepted.headers.get('content-type')).toBe('text/html; charset=utf-8');
  const success = await accepted.text();

  expect(success).toContain('<title>Study</title>');
  expect(success).not.toBe(failure);
  expect(success).not.toContain('provider-code');
});
