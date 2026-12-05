/** @file The typed client of a launched test application's control surface. */
import { createORPCClient } from '@orpc/client';
import { RPCLink } from '@orpc/client/fetch';
import type { ContractRouterClient } from '@orpc/contract';
import { rpcPath, studyErrorOf, wireJsonSerializers } from '@study/contracts';

import type { ControlContract } from './contract.ts';

export type ControlClient = ContractRouterClient<ControlContract>;

/** Calls reject as `StudyError` with their public kind, as product calls do. */
export function createControlClient(url: string): ControlClient {
  const link = new RPCLink({
    customJsonSerializers: wireJsonSerializers,
    url: new URL(rpcPath, url).href,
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
