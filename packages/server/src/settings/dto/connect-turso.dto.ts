import { z } from 'zod';

export const tursoHostname = z.string().regex(/^[a-z0-9-]+(?:\.[a-z0-9-]+)*\.turso\.io$/);

export const connectTursoSchema = z.object({
  accessToken: z.string().trim().min(1).max(8192),
  confirmedHostname: tursoHostname.optional()
});

export type ConnectTurso = z.infer<typeof connectTursoSchema>;

export const tursoConnectionSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal('connected') }),
  z.object({ status: z.literal('confirmation_required'), hostname: tursoHostname })
]);

export const tursoStatusSchema = z.discriminatedUnion('status', [
  z.object({ status: z.literal(['unavailable', 'onboarding', 'invalid_replica']) }),
  z.object({ status: z.literal('disconnected'), database: z.string() }),
  z.object({
    status: z.enum(['connected', 'syncing', 'retrying', 'paused']),
    hostname: tursoHostname
  })
]);

export type TursoStatus = z.infer<typeof tursoStatusSchema>;
