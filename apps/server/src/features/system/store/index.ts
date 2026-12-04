/** @file System row access; its writes refresh live queries on `system`. */

import { defineStore } from '@study/server';

import { makeBackupRows } from './backup.ts';
import { makeHealthRows } from './health.ts';
import { makeSearchRows } from './search.ts';

export const SystemStore = defineStore('system', makeSearchRows, makeBackupRows, makeHealthRows);
