import type { z } from 'zod';

import { providerFailed } from '../errors.ts';

/** Fails with the status the provider answered, honouring its `Retry-After`. */
export async function failure(response: Response): Promise<never> {
  if (!response.bodyUsed) await response.body?.cancel();

  throw providerFailed(response.status, response.headers.get('Retry-After'));
}

/** The response's JSON body in the shape `schema` expects; any other shape is a provider failure. */
export async function decoded<S extends z.ZodType>(
  response: Response,
  schema: S
): Promise<z.output<S>> {
  const parsed = schema.safeParse(await response.json());

  if (!parsed.success) throw providerFailed(response.status);

  return parsed.data;
}
