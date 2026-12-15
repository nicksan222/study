import { z } from 'zod';

import { SignInValidation } from './sign-in.validation.ts';

/** OpenAI's local-app flow requires an IPv4 HTTP loopback callback. */
export const signInCallbackUrlSchema = z.string().refine(SignInValidation.loopbackCallback);

const loopbackOrigin = 'http://127.0.0.1';

/** The query of the browser's sign-in redirect, read from the original request target. */
export const callbackQuerySchema = z
  .string()
  .refine(SignInValidation.parsesAgainst(loopbackOrigin))
  .transform((value) => new URL(value, loopbackOrigin).searchParams);

export const startSignInInputSchema = z.object({
  provider: z.enum(['chatgpt', 'huggingface', 'openrouter-signin']).optional(),
  reconsent: z.boolean().optional(),
  callbackUrl: signInCallbackUrlSchema.optional()
});

export const finishSignInInputSchema = z.object({ attemptId: z.string() });

export const cancelSignInInputSchema = z.object({ attemptId: z.string().optional() });

export type CallbackQuery = z.output<typeof callbackQuerySchema>;

export type StartSignInInput = z.infer<typeof startSignInInputSchema>;

export type FinishSignInInput = z.infer<typeof finishSignInInputSchema>;

export type CancelSignInInput = z.infer<typeof cancelSignInInputSchema>;
