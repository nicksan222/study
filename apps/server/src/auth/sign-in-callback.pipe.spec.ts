import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';

import { callbackQuerySchema, SignInCallbackPipe } from './sign-in-callback.pipe.ts';

const metadata = { type: 'custom', schema: callbackQuerySchema } as const;

describe('SignInCallbackPipe', () => {
  let module: TestingModule;
  let pipe: SignInCallbackPipe;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [SignInCallbackPipe]
    }).compile();
    pipe = module.get(SignInCallbackPipe);
  });

  afterEach(() => module?.close());

  test('decodes the callback query without losing repeated parameters', async () => {
    const query = await pipe.transform<unknown>(
      '/auth/callback?code=a%2Bb&error_description=try+again&scope=one&scope=two',
      metadata
    );

    expect(query).toBeInstanceOf(URLSearchParams);
    expect([...(query as URLSearchParams)]).toEqual([
      ['code', 'a+b'],
      ['error_description', 'try again'],
      ['scope', 'one'],
      ['scope', 'two']
    ]);
  });

  test('reports invalid input with a fixed message and retains the validation issues', async () => {
    await expect(pipe.transform('http://[invalid-callback', metadata)).rejects.toThrow(
      expect.objectContaining({
        kind: 'invalid_input',
        message: 'Invalid sign-in callback',
        cause: [expect.objectContaining({ message: expect.any(String) })]
      })
    );
  });
});
