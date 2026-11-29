/** @file Reserves import destinations under the publication guard. */

import { publicationTransaction } from '@study/server';

import { advanceImport } from './import-state.ts';
import type { ImportAttempt } from './import-state.ts';
import { reserveImport as reserveImportInTransaction } from './publication.ts';

export const reserveImport = (input: ImportAttempt) =>
  publicationTransaction((tx) =>
    advanceImport(tx, input, (state) => reserveImportInTransaction(tx, state))
  );
