/** @file Shares the OAuth token endpoint request and its failure classification between sign-in and refresh. Both keep failures in the same typed StudyError boundary. */

import { StudyError } from '@study/contracts';

import { requestBytes } from '#server/platform/http/index';

/** Resolves an issuer path regardless of a trailing slash on the configured issuer. */
export const issuerUrl = (issuer: string, path: string) => `${issuer.replace(/\/$/, '')}${path}`;

/** Posts a token grant with the shared time and size bounds. */
export const requestToken = (
  issuer: string,
  form: Record<string, string>,
  fetch?: (...args: Parameters<typeof globalThis.fetch>) => ReturnType<typeof globalThis.fetch>
) =>
  requestBytes(issuerUrl(issuer, '/api/accounts/oauth/token'), {
    body: new URLSearchParams(form).toString(),
    timeoutMs: 30_000,
    maxBytes: 1024 * 1024,
    fetch
  });

export function assertTokenResponse(status: number, message: string) {
  if (status < 200 || status >= 300)
    throw new StudyError(
      [400, 401, 403].includes(status) ? 'auth' : status === 429 ? 'rate_limited' : 'transient',
      message
    );
}
