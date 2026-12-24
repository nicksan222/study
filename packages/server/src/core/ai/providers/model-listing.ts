import { z } from 'zod';

import { StudyError } from '#api/errors';

import { readBounded } from './chatgpt/bounded-read.ts';
import type { ListingAccess } from './model-strategy.types.ts';

const maxListingBytes = 8 * 1024 * 1024;

const maxPages = 10;

function listingFailure(status: number): StudyError {
  if (status === 400 || status === 401 || status === 403)
    return new StudyError('auth', 'Model provider rejected the credential');

  if (status === 429) return new StudyError('rate_limited', 'Model listing rate limited');

  return new StudyError('transient', 'Model listing unavailable');
}

/** Reads one listing response; every failure is a `StudyError` that never carries the key. */
export async function readListing<S extends z.ZodType>(
  url: string,
  headers: Readonly<Record<string, string>>,
  schema: S,
  { request, signal }: ListingAccess
): Promise<z.infer<S>> {
  const response = await request(url, {
    headers: { accept: 'application/json', ...headers },
    redirect: 'error',
    signal
  }).catch((cause: unknown) => {
    throw new StudyError('transient', 'Model listing unavailable', { cause });
  });

  if (!response.ok) {
    await response.body?.cancel();

    throw listingFailure(response.status);
  }

  const body = new TextDecoder().decode(await readBounded(response, maxListingBytes));

  try {
    return schema.parse(JSON.parse(body));
  } catch (cause) {
    throw new StudyError('transient', 'Invalid model listing', { cause });
  }
}

/** Follows page tokens until the provider stops sending one. */
export async function readPages<T>(
  page: (token: string | undefined) => Promise<{ items: readonly T[]; next?: string | undefined }>
): Promise<T[]> {
  const found: T[] = [];
  let token: string | undefined;

  for (let index = 0; index < maxPages; index++) {
    const { items, next } = await page(token);

    found.push(...items);

    if (!next) break;

    token = next;
  }

  return found;
}

/** Keeps the entries that parse, so one malformed model does not hide the others. */
export function entries<S extends z.ZodType>(schema: S) {
  return z.array(z.unknown()).transform((values) =>
    values.flatMap((value) => {
      const parsed = schema.safeParse(value);

      return parsed.success ? [parsed.data] : [];
    })
  );
}

const firstPlausibleRelease = Date.UTC(2020, 0) / 1000;

/** The release date for a `created` timestamp, ignoring the placeholders some providers send. */
export function releaseDate(created: number | null | undefined): string | undefined {
  return created && created >= firstPlausibleRelease && created < 1e11
    ? new Date(created * 1000).toISOString().slice(0, 10)
    : undefined;
}
