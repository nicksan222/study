/** @file Requests another answer for a compatible retained message. */

import type { reanswerInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { requestTarget } from './request-targets.ts';

export function reanswer(input: typeof reanswerInputSchema.Type) {
  return transaction((tx) => requestTarget(tx, { ...input, origin: 'answer' }));
}
