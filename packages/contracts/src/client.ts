import { createORPCClient, ORPCError } from '@orpc/client';
import type { ClientLink } from '@orpc/client';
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
  readonly fetch?: (request: Request) => Promise<Response>;
}

/** HTTP transport with Study wire serializers and typed server failures. */
export function createStudyLink(
  { url, fetch: send }: StudyClientOptions,
  mapError: (error: unknown) => unknown = (error) => error
): ClientLink<object> {
  return new RPCLink({
    customJsonSerializers: wireJsonSerializers,
    url: async () => `${typeof url === 'string' ? url : await url()}${rpcPath}`,
    ...(send ? { fetch: (request: Request) => send(request) } : {}),
    interceptors: [
      async ({ next }) => {
        try {
          return await next();
        } catch (error) {
          throw mapError(studyErrorOf(error));
        }
      }
    ]
  });
}

/** Typed HTTP client with the Study contract. */
export function createStudyClient(options: StudyClientOptions): StudyClient {
  return createORPCClient(createStudyLink(options));
}

function studyErrorOf(error: unknown): unknown {
  if (error instanceof ORPCError && isFailure(error.data))
    return new StudyError(error.data.kind, error.data.message, {
      cause: error,
      retryAfterMs: error.data.retryAfterMs,
      ...(error.data.resource ? { resource: error.data.resource } : {})
    });

  return error;
}
