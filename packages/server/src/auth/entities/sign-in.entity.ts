import { z } from 'zod';

export const signInStatusSchema = z.object({
  provider: z.enum(['huggingface', 'openrouter-signin']).optional(),
  username: z.string().optional(),
  signedIn: z.boolean(),
  email: z.string().nullable(),
  sharing: z.boolean()
});

export type SignInStatus = z.infer<typeof signInStatusSchema>;

export const signInAttemptSchema = z.object({
  url: z.url({ protocol: /^https?$/ }),
  attemptId: z.uuid()
});

export type SignInAttempt = z.infer<typeof signInAttemptSchema>;
