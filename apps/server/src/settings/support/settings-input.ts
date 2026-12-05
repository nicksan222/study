import { StudyError } from '@study/contracts';
import type { z } from 'zod';

export function parseSetting<S extends z.ZodType>(
  schema: S,
  value: unknown,
  message: string
): z.output<S> {
  const parsed = schema.safeParse(value);

  if (!parsed.success) throw new StudyError('invalid_input', message, { cause: parsed.error });

  return parsed.data;
}
