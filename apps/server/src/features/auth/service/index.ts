/** @file Composes auth application operations behind the feature boundary. */

import { defineService } from '@study/server';
import type { Transaction } from '@study/server';

import { AuthStore } from '#server/features/auth/store/index';

import { makeAuth } from './session.ts';

export const Auth = defineService('study/Auth', makeAuth, {
  validateBackup: (tx: Transaction) => tx.store(AuthStore).backupSanitized(),
  sanitizeBackup: (tx: Transaction) => tx.store(AuthStore).sanitizeBackup()
});
