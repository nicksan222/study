/** @file Requests a rewrite of an exact message version. */

import type { rewriteMessageInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { requestTarget } from './request-targets.ts';

export function rewriteMessage(input: typeof rewriteMessageInputSchema.Type) {
  return transaction((tx) => requestTarget(tx, input));
}
