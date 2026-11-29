/** @file Publishes one item for the current import attempt. */

import { publicationTransaction } from '@study/server';

import { advanceImport } from './import-state.ts';
import type { ImportAttempt } from './import-state.ts';
import { publishImportItem as publishImportItemInTransaction } from './publication.ts';

export const publishImportItem = (input: ImportAttempt & { key: string }) =>
  publicationTransaction((tx) =>
    advanceImport(tx, input, (state) => publishImportItemInTransaction(tx, state, input.key))
  );
