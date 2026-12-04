import { createORPCClient, ORPCError } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';

import type { Contract } from './contract.ts';
import { isFailure, StudyError } from './errors.ts';
import { rpcPath } from './protocol.ts';
import { wireJsonSerializers } from './wire.ts';

export type StudyClient = ContractRouterClient<Contract>;

export interface StudyClientOptions {
  /** Server origin, such as `http://127.0.0.1:4000`. */
  readonly url: string | (() => string | Promise<string>);
  readonly fetch?: typeof fetch;
}

/** Typed HTTP client; server failures reject as `StudyError` with their public kind. */
export function createStudyClient({ url, fetch: send }: StudyClientOptions): StudyClient {
  const link = new RPCLink({
    customJsonSerializers: wireJsonSerializers,
    url: async () => `${typeof url === 'string' ? url : await url()}${rpcPath}`,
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

  return createORPCClient(link);
}

export function studyErrorOf(error: unknown): unknown {
  if (error instanceof ORPCError && isFailure(error.data))
    return new StudyError(error.data.kind, error.data.message, {
      cause: error,
      retryAfterMs: error.data.retryAfterMs,
      ...(error.data.resource ? { resource: error.data.resource } : {})
    });

  return error;
}
