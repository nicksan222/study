import { ConflictException, Controller, Get, Res } from '@nestjs/common';
import type { INestApplication } from '@nestjs/common';
import { APP_FILTER, HttpAdapterHost } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { afterAll, beforeAll, describe, expect, test } from 'vite-plus/test';

import { StudyErrorFilter } from './study-error.filter.ts';

@Controller()
class FilterTestController {
  constructor(private readonly adapterHost: HttpAdapterHost) {}

  @Get('conflict')
  conflict(): never {
    throw new ConflictException('Resource was changed', {
      description: 'example.stale_resource',
      cause: new Error('Private storage details')
    });
  }

  @Get('sent')
  sent(@Res() response: unknown): never {
    this.adapterHost.httpAdapter.reply(response, 'Accepted', 202);

    throw new Error('Failure after the response');
  }
}

describe('StudyErrorFilter', () => {
  let app: INestApplication;
  let url: string;

  beforeAll(async () => {
    const module = await Test.createTestingModule({
      controllers: [FilterTestController],
      providers: [{ provide: APP_FILTER, useClass: StudyErrorFilter }]
    }).compile();

    app = module.createNestApplication({ logger: false });
    await app.listen(0, '127.0.0.1');
    url = await app.getUrl();
  });

  afterAll(() => app?.close());

  test('preserves a native HTTP status and returns only public failure fields', async () => {
    const response = await fetch(url + '/conflict');

    expect(response.status).toBe(409);
    expect(await response.json()).toStrictEqual({
      kind: 'invalid_input',
      reason: 'example.stale_resource',
      message: 'Resource was changed',
      retryAfterMs: null
    });
  });

  test('keeps a response intact when the handler throws after sending it', async () => {
    const response = await fetch(url + '/sent');

    expect(response.status).toBe(202);
    expect(await response.text()).toBe('Accepted');
  });
});
