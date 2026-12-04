import { z } from 'zod';

export const signInStatusSchema = z.object({
  signedIn: z.boolean(),
  email: z.string().nullable(),
  sharing: z.boolean()
});

export type SignInStatus = z.infer<typeof signInStatusSchema>;

export const signInAttemptSchema = z.object({
  url: z.string(),
  attemptId: z.string()
});

export type SignInAttempt = z.infer<typeof signInAttemptSchema>;
