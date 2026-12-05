import { Test } from '@nestjs/testing';
import type { TestingModule } from '@nestjs/testing';
import { StudyError } from '@study/contracts';
import { afterEach, beforeEach, describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { ZodValidationPipe } from './zod-validation.pipe.ts';

describe('ZodValidationPipe', () => {
  const schema = z.object({ title: z.string().trim().min(1) });
  let module: TestingModule;
  let pipe: ZodValidationPipe<typeof schema>;

  beforeEach(async () => {
    module = await Test.createTestingModule({
      providers: [
        {
          provide: ZodValidationPipe,
          useFactory: () => new ZodValidationPipe(schema, 'Invalid note')
        }
      ]
    }).compile();
    pipe = module.get(ZodValidationPipe);
  });

  afterEach(() => module?.close());

  test('returns the parsed value', () => {
    expect(pipe.transform({ title: '  Cells  ' })).toEqual({ title: 'Cells' });
  });

  test('rejects invalid input as invalid_input with its own message', () => {
    const failure = (() => {
      try {
        return pipe.transform({ title: ' ' });
      } catch (error) {
        return error;
      }
    })();

    expect(failure).toBeInstanceOf(StudyError);
    expect(failure).toMatchObject({ kind: 'invalid_input', message: 'Invalid note' });
  });
});
