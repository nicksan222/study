import { z } from 'zod';

import { SignInValidation } from './sign-in.validation.ts';

/** OpenAI's local-app flow requires an IPv4 HTTP loopback callback. */
export const loopbackCallbackUrlSchema = z.string().refine(SignInValidation.loopbackCallback);

/** An app that runs the server in the browser receives the redirect on a page of its own. */
export const pageCallbackUrlSchema = z.string().refine(SignInValidation.pageCallback);

const signInCallbackUrlSchema = z.union([loopbackCallbackUrlSchema, pageCallbackUrlSchema]);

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

/** The query the redirect left on the app's callback page. */
export const receiveSignInCallbackInputSchema = z.object({ query: z.string().max(16_384) });

export const finishSignInInputSchema = z.object({ attemptId: z.string() });

export const cancelSignInInputSchema = z.object({ attemptId: z.string().optional() });

export type CallbackQuery = z.output<typeof callbackQuerySchema>;

export type StartSignInInput = z.infer<typeof startSignInInputSchema>;

export type ReceiveSignInCallbackInput = z.infer<typeof receiveSignInCallbackInputSchema>;

export type FinishSignInInput = z.infer<typeof finishSignInInputSchema>;

export type CancelSignInInput = z.infer<typeof cancelSignInInputSchema>;
