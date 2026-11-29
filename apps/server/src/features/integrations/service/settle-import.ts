/** @file Records the outcome of the current import attempt. */

import type { ErrorKind } from '@study/contracts';
import { publicationTransaction } from '@study/server';

import { advanceImport } from './import-state.ts';
import type { ImportAttempt } from './import-state.ts';

export const settleImport = (
  input: ImportAttempt & { errorKind: ErrorKind | null; key?: string }
) =>
  publicationTransaction((tx) =>
    advanceImport(tx, input, (state) => ({
      ...state,
      status: input.errorKind ? 'failed' : 'completed',
      errorKind: input.errorKind,
      items: state.items.map((item) =>
        item.key === input.key ? { ...item, status: 'failed', errorKind: input.errorKind } : item
      )
    }))
  );
