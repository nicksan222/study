/** @file The typed client of a launched test application's control surface. */
import { createORPCClient } from '@orpc/client';
import type { ContractRouterClient } from '@orpc/contract';
import { createStudyLink } from '@study/contracts';

import type { ControlContract } from './contract.ts';

export type ControlClient = ContractRouterClient<ControlContract>;

/** Calls reject as `StudyError` with their public kind, as product calls do. */
export function createControlClient(url: string): ControlClient {
  return createORPCClient(createStudyLink({ url: new URL(url).origin }));
}
