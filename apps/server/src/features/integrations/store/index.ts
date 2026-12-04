/** @file Integration row access; its writes refresh live queries on `integrations`. */

import { defineStore } from '@study/server';

import { makeContentRows } from './content.ts';
import { makeImportRows } from './imports.ts';
import { makeReceiptRows } from './receipts.ts';

export const IntegrationsStore = defineStore(
  'integrations',
  makeImportRows,
  makeContentRows,
  makeReceiptRows
);
