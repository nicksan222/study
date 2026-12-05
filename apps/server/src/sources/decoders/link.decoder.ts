import { StudyError } from '@study/contracts';

import { orStudyError } from './common.decoder.ts';

export interface FetchedLink {
  readonly url: string;
  readonly bytes: Uint8Array;
  readonly mime: string;
  readonly name: string;
}

export interface FetchLinkOptions {
  readonly maxBytes?: number;
  readonly maxRedirects?: number;
  readonly timeoutMs?: number;
  readonly signal?: AbortSignal;
  readonly fetch?: (input: URL, init: RequestInit) => Promise<Response>;
}

/** Accepts only HTTP and HTTPS addresses without embedded credentials. */
export function validateLink(address: string): string {
  const trimmed = address.trim();

  try {
    const url = new URL(trimmed);

    if (['http:', 'https:'].includes(url.protocol) && !url.username && !url.password)
      return trimmed;
  } catch {
    // Reported below with the same message as an unsupported scheme.
  }

  throw new StudyError(
    'invalid_input',
    'Only HTTP and HTTPS URLs without credentials are supported'
  );
}

function statusFailure(status: number): StudyError {
  return new StudyError(
    status === 429 ? 'rate_limited' : status >= 500 ? 'transient' : 'invalid_input',
    `Page request failed with HTTP ${status}`
  );
}

function tooLarge(): StudyError {
  return new StudyError('invalid_input', 'Page exceeds the size limit');
}

async function discard(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => undefined);
}

async function boundedBytes(response: Response, limit: number): Promise<Uint8Array> {
  const declared = Number(response.headers.get('content-length'));

  if (Number.isFinite(declared) && declared > limit) throw tooLarge();

  if (!response.body) return new Uint8Array();

  const chunks: Uint8Array[] = [];
  let size = 0;

  for await (const chunk of response.body) {
    size += chunk.byteLength;

    if (size > limit) {
      await discard(response);

      throw tooLarge();
    }

    chunks.push(chunk);
  }

  return new Uint8Array(Bun.concatArrayBuffers(chunks));
}

/** The next address of a redirect, validated like the first. */
function redirectTarget(response: Response, from: URL, remaining: number): URL {
  const location = response.headers.get('location');

  if (!location || remaining <= 0)
    throw new StudyError('invalid_input', 'Invalid or excessive redirects');

  return new URL(validateLink(new URL(location, from).href));
}

async function followRedirects(
  address: string,
  options: FetchLinkOptions,
  signal: AbortSignal
): Promise<FetchedLink> {
  const send = options.fetch ?? ((input: URL, init: RequestInit) => fetch(input, init));
  let url = new URL(validateLink(address));
  let remaining = options.maxRedirects ?? 5;
  let response = await send(url, { redirect: 'manual', signal, headers });

  while (response.status >= 300 && response.status < 400) {
    await discard(response);
    url = redirectTarget(response, url, remaining--);
    response = await send(url, { redirect: 'manual', signal, headers });
  }

  if (response.status < 200 || response.status >= 300) {
    await discard(response);

    throw statusFailure(response.status);
  }

  return fetchedLink(response, url, options.maxBytes ?? 32 * 1024 * 1024);
}

async function fetchedLink(response: Response, url: URL, maxBytes: number): Promise<FetchedLink> {
  const bytes = await boundedBytes(response, maxBytes);
  const mime = (response.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();

  return {
    url: url.href,
    bytes,
    mime: !mime || mime === 'application/xhtml+xml' ? 'text/html' : mime,
    name: url.pathname.split('/').pop() || url.hostname
  };
}

const headers = { accept: 'text/html,application/xhtml+xml,text/plain,application/pdf,*/*' };

/** Fetches one page, validating every redirect target and bounding size and time. */
export async function fetchLink(
  address: string,
  options: FetchLinkOptions = {}
): Promise<FetchedLink> {
  const timeout = AbortSignal.timeout(options.timeoutMs ?? 15_000);
  const signal = options.signal ? AbortSignal.any([options.signal, timeout]) : timeout;

  try {
    return await followRedirects(address, options, signal);
  } catch (cause) {
    if (timeout.aborted && !options.signal?.aborted)
      throw new StudyError('transient', 'HTTP request timed out', { cause });

    if (options.signal?.aborted)
      throw new StudyError('cancelled', 'HTTP request was cancelled', { cause });

    throw orStudyError('transient', 'HTTP request failed')(cause);
  }
}
