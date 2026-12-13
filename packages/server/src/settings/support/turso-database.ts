import { z } from 'zod';

import type { Fetch } from '#core/http/http-fetch.service';

import * as featureErrors from '../errors.ts';

const loopbackHosts = new Set(['localhost', '127.0.0.1', '[::1]']);

const verification = JSON.stringify({
  requests: [{ type: 'execute', stmt: { sql: 'SELECT 1' } }, { type: 'close' }]
});

const pipelineSchema = z.object({ results: z.array(z.object({ type: z.string() })).min(1) });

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

/** Runs `SELECT 1` through the database's HTTP pipeline; the token never appears in errors. */
export async function verifyTursoDatabase(fetch: Fetch, origin: string, token: string) {
  const response = await fetch(`${origin}/v2/pipeline`, {
    method: 'POST',
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: verification,
    redirect: 'error',
    signal: AbortSignal.timeout(10_000)
  }).catch((cause: unknown) => Promise.reject(unreachable(cause)));

  if (!response.ok) {
    await response.body?.cancel();

    throw response.status === 401 || response.status === 403
      ? featureErrors.credentialsRejected('Turso rejected the credentials')
      : unreachable();
  }

  const parsed = pipelineSchema.safeParse(await response.json().catch(() => null));

  if (parsed.data?.results[0]?.type !== 'ok') throw unreachable();
}
