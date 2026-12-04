import type { PipeTransform } from '@nestjs/common';
import { StudyError } from '@study/contracts';
import type { z } from 'zod';

/**
 * Parses a value that enters outside an RPC contract (a file payload, a workflow or outbox input,
 * a callback query) with its Zod schema: `@Body(new ZodValidationPipe(schema))` or
 * `new ZodValidationPipe(schema).transform(value)`. A mismatch is `invalid_input`.
 */
export class ZodValidationPipe<S extends z.ZodType> implements PipeTransform<unknown, z.output<S>> {
  constructor(
    private readonly schema: S,
    private readonly message = 'Invalid input'
  ) {}

  transform(value: unknown): z.output<S> {
    const parsed = this.schema.safeParse(value);

    if (!parsed.success)
      throw new StudyError('invalid_input', this.message, { cause: parsed.error });

    return parsed.data;
  }
}
