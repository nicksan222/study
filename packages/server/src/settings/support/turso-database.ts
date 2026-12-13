import { z } from 'zod';

import type { Fetch } from '#core/http/http-fetch.service';

import * as featureErrors from '../errors.ts';

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

/** A statement argument in Hrana's JSON encoding; blobs travel as base64. */
export type TursoValue =
  | { type: 'text' | 'integer'; value: string }
  | { type: 'blob'; base64: string };

export type TursoStatement = { sql: string; args?: TursoValue[] };

/** The database origin, its token and the HTTP client; the token never leaves the request header. */
export type TursoRemote = { fetch: Fetch; origin: string; token: string };

const pipelineSchema = z.object({
  results: z
    .array(
      z.object({
        type: z.string(),
        response: z
          .object({ result: z.object({ affected_row_count: z.number() }).partial().optional() })
          .optional()
      })
    )
    .min(1)
});

const unreachable = (cause?: unknown) =>
  featureErrors.temporarilyUnavailable('Turso database unreachable', { cause });

/**
 * The HTTPS origin of a Turso database URL. `libsql:` and `https:` URLs are accepted, and
 * plain `http:` only on a loopback host. Paths, queries and embedded credentials are dropped.
 */
export function tursoOrigin(value: string): string {
  const url = URL.parse(value);
  const local = url?.protocol === 'http:' && loopbackHosts.has(url.hostname);

  if (!url?.hostname || !(local || url.protocol === 'libsql:' || url.protocol === 'https:'))
    throw featureErrors.invalidInput('Invalid Turso database URL');

  return `${local ? 'http' : 'https'}://${url.host}`;
}

/**
 * Runs statements in order through one HTTP pipeline request and returns each one's affected
 * row count. Rejected credentials fail as `auth`; anything else, including a failed statement,
 * as `transient`. The token never appears in errors.
 */
export async function runTursoPipeline(
  { fetch, origin, token }: TursoRemote,
  statements: readonly TursoStatement[],
  timeoutMs = 30_000
): Promise<number[]> {
  const response = await fetch(`${origin}/v2/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: JSON.stringify({
      requests: [...statements.map((stmt) => ({ type: 'execute', stmt })), { type: 'close' }]
    }),
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs)
  }).catch((cause: unknown) => Promise.reject(unreachable(cause)));

  if (!response.ok) {
    await response.body?.cancel();

    throw response.status === 401 || response.status === 403
      ? featureErrors.credentialsRejected('Turso rejected the credentials')
      : unreachable();
  }

  const results = pipelineSchema
    .safeParse(await response.json().catch(() => null))
    .data?.results.slice(0, statements.length);

  if (results?.length !== statements.length || results.some((result) => result.type !== 'ok'))
    throw unreachable();

  return results.map((result) => result.response?.result?.affected_row_count ?? 0);
}

/** Runs `SELECT 1` through the database's HTTP pipeline. */
export async function verifyTursoDatabase(remote: TursoRemote): Promise<void> {
  await runTursoPipeline(remote, [{ sql: 'SELECT 1' }], 10_000);
}
