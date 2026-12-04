import { StudyError } from '@study/contracts';
import { describe, expect, test } from 'vite-plus/test';
import { z } from 'zod';

import { ZodValidationPipe } from './zod-validation.pipe.ts';

describe('ZodValidationPipe', () => {
  const pipe = new ZodValidationPipe(z.object({ title: z.string().trim().min(1) }), 'Invalid note');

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
