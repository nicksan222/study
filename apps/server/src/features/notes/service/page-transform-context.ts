/** @file Reads captured evidence retained for a page transform. */

import { StudyError } from '@study/contracts';
import { transaction } from '@study/server';

import { transformInTransaction } from '#server/features/pages/index';

import { readCapturedContext } from './context.ts';

export function pageTransformContext(value: { requestId: string }) {
  return transaction((tx) => {
    const request = transformInTransaction(tx, value);
    const context = readCapturedContext(tx, request.contextRequestId);

    if (request.cancelled || context.instruction !== request.instruction)
      throw new StudyError('cancelled', 'Page generation is unavailable');

    return context;
  });
}
