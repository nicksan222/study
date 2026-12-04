/** @file Auth row access; its writes refresh live queries on `auth`. */

import { defineStore } from '@study/server';

import { makeAccountRows } from './account.ts';
import { makeApiKeyRows } from './api-keys.ts';

export const AuthStore = defineStore('auth', makeAccountRows, makeApiKeyRows);
