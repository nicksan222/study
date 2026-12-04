import { createORPCClient, DynamicLink } from '@orpc/client';
import type { ClientLink } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { rpcPath, studyErrorOf, wireJsonSerializers } from '@study/contracts';
import type { StudyClient } from '@study/contracts';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';

import { serverUrl } from './native.ts';

export type { StudyClient };

export interface ServerLinkOptions {
  /** Server origin; defaults to the browser origin or the desktop host's private server. */
  readonly url?: () => string | Promise<string>;
  readonly fetch?: typeof fetch;
}

/** HTTP link to the Study server; server failures reject as `StudyError`. */
export function createServerLink(options: ServerLinkOptions = {}): ClientLink<object> {
  const url = options.url ?? serverUrl;
  const send = options.fetch;

  return new RPCLink({
    customJsonSerializers: wireJsonSerializers,
    url: async () => `${await url()}${rpcPath}`,
    ...(send ? { fetch: (request: Request) => send(request) } : {}),
    interceptors: [
      async ({ next }) => {
        try {
          return await next();
        } catch (error) {
          throw studyErrorOf(error);
        }
      }
    ]
  });
}

let active: ClientLink<object> | undefined;

/** Route every call through `link`, such as a test fake or a link to another server. */
export function configureRpcTransport(link: ClientLink<object>): void {
  active = link;
}

export function currentTransport(): ClientLink<object> {
  active ??= createServerLink();

  return active;
}

/** Typed contract client; calls go to the link configured when they start. */
export const client: StudyClient = createORPCClient(new DynamicLink(() => currentTransport()));

/** TanStack Query options for every procedure, keyed by `[path, { type, input }]`. */
export const orpc = createTanstackQueryUtils(client);
