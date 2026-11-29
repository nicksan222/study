/** @file Requests conversion of the active message text. */

import type { convertMessageInputSchema } from '@study/contracts';
import { transaction } from '@study/server';

import { requestConversion } from './request-targets.ts';

export function convertMessage(input: typeof convertMessageInputSchema.Type) {
  return transaction((tx) => requestConversion(tx, input));
}
