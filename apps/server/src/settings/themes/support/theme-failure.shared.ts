import { z } from 'zod';

import { failureSchema } from '../../../api/errors.ts';

/** Stable reasons clients can narrow on when handling theme operations. */
export const themeFailureSchema = z.discriminatedUnion('reason', [
  failureSchema.extend({
    kind: z.literal('invalid_input'),
    reason: z.literal('themes.invalid_file')
  }),
  failureSchema.extend({ kind: z.literal('not_found'), reason: z.literal('themes.not_found') }),
  failureSchema.extend({
    kind: z.literal('invalid_input'),
    reason: z.literal('themes.write_conflict')
  }),
  failureSchema.extend({ kind: z.literal('invalid_input'), reason: z.literal('themes.read_only') })
]);

export type ThemeFailure = z.infer<typeof themeFailureSchema>;
