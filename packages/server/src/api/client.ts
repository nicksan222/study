import { createORPCClient, onError, ORPCError } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import { RPCLink as PortRPCLink } from '@orpc/client/message-port';
import type { SupportedMessagePort } from '@orpc/client/message-port';
import type { StandardRPCLinkOptions } from '@orpc/client/standard';
import type { ContractRouterClient } from '@orpc/contract';

import type { Contract } from './contract.ts';
import { asStudyError, isFailure } from './errors.ts';
import { rpcPath } from './protocol.ts';
import { wireJsonSerializers } from './wire.ts';

export type StudyClient = ContractRouterClient<Contract>;

/** Recasts a failure, already a `StudyError` when the server sent one, as the caller's own error. */
type MapError = (error: unknown) => unknown;

const unchanged: MapError = (error) => error;

export interface StudyClientOptions {
  /** Server origin, such as `http://127.0.0.1:4000`. */
  readonly url: string | (() => string | Promise<string>);
  readonly fetch?: (request: Request) => Promise<Response>;
}

/** Typed HTTP client; server failures reject as `StudyError` with their public kind. */
export function createStudyClient(options: StudyClientOptions): StudyClient {
  return createORPCClient(createStudyLink(options));
}

/** HTTP transport shared by the standalone client and application query hooks. */
export function createStudyLink(
  { url, fetch: send }: StudyClientOptions,
  mapError: MapError = unchanged
) {
  return new RPCLink({
    ...studyLinkOptions(mapError),
    url: async () => {
      const origin = typeof url === 'string' ? url : await url();

      return `${origin.replace(/\/$/, '')}${rpcPath}`;
    },
    ...(send ? { fetch: (request: Request) => send(request) } : {})
  });
}

/** Transport to a Study server behind a message port, such as one running in a Web Worker. */
export function createStudyPortLink(port: SupportedMessagePort, mapError: MapError = unchanged) {
  return new PortRPCLink({ ...studyLinkOptions(mapError), port });
}

/** What every transport shares: the wire format and `StudyError` failures. */
function studyLinkOptions(mapError: MapError): Omit<StandardRPCLinkOptions<object>, 'url'> {
  return {
    customJsonSerializers: wireJsonSerializers,
    interceptors: [
      onError((error) => {
        throw mapError(studyErrorOf(error));
      })
    ]
  };
}

function studyErrorOf(error: unknown): unknown {
  if (error instanceof ORPCError && isFailure(error.data)) return asStudyError(error.data, error);

  return error;
}
