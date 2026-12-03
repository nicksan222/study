/** @file Composes auth persistence with canonical typed store declarations. */

import { preferences, sql } from '@study/db';
import { defineStore, storeQuery } from '@study/server';
import { Schema } from 'effect';

import { makeAuthGenerationStore, makeAuthStore, providerScope, scope } from './account.ts';
import { makeApiKeyStore } from './api-keys.ts';

export const AuthGenerationStore = defineStore({
  name: 'study/AuthGenerationStore',
  entity: { singular: 'credentialGeneration', plural: 'credentialGenerations' },
  make: (resources) => makeAuthGenerationStore(resources)
});

export const AuthStore = defineStore({
  name: 'study/AuthStore',
  entity: { singular: 'account', plural: 'accounts' },
  make: (resources) => makeAuthStore(resources)
});

export const ApiKeyStore = defineStore({
  name: 'study/ApiKeyStore',
  entity: { singular: 'apiKeys', plural: 'apiKeySets' },
  make: (resources) => makeApiKeyStore(resources)
});

export const AuthBackupStore = defineStore({
  name: 'study/AuthBackupStore',
  entity: { singular: 'backupSanitized', plural: 'backupSanitizedAccounts' },
  make: ({ db }) => ({
    queries: {
      backupSanitized: storeQuery({
        role: 'required',
        input: Schema.Void,
        output: Schema.Boolean,
        run: () =>
          !db.orm
            .select()
            .from(preferences)
            .where(sql`${preferences.scope} IN (${scope}, ${providerScope})`)
            .get()
      })
    },
    mutations: {}
  })
});
