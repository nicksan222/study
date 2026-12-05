import type { z } from 'zod';

import * as featureErrors from '../errors.ts';

export function parseSetting<S extends z.ZodType>(
  schema: S,
  value: unknown,
  message: string
): z.output<S> {
  const parsed = schema.safeParse(value);

  if (!parsed.success) throw featureErrors.invalidInput(message, { cause: parsed.error });

  return parsed.data;
}
