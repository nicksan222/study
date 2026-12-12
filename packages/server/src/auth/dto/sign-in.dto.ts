import { z } from 'zod';

function loopbackCallback(value: string) {
  try {
    const url = new URL(value);

    return (
      url.protocol === 'http:' &&
      url.hostname === '127.0.0.1' &&
      url.pathname === '/auth/callback' &&
      !url.search &&
      !url.hash &&
      !url.username &&
      !url.password
    );
  } catch {
    return false;
  }
}

/** OpenAI's local-app flow requires an IPv4 HTTP loopback callback. */
export const signInCallbackUrlSchema = z.string().refine(loopbackCallback);

export const startSignInInputSchema = z.object({
  provider: z.enum(['chatgpt', 'huggingface', 'openrouter-signin']).optional(),
  reconsent: z.boolean().optional(),
  callbackUrl: signInCallbackUrlSchema.optional()
});

export const finishSignInInputSchema = z.object({ attemptId: z.string() });

export const cancelSignInInputSchema = z.object({ attemptId: z.string().optional() });

export type StartSignInInput = z.infer<typeof startSignInInputSchema>;

export type FinishSignInInput = z.infer<typeof finishSignInInputSchema>;

export type CancelSignInInput = z.infer<typeof cancelSignInInputSchema>;
