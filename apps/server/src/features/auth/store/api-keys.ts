/** @file Reads and writes private AI provider API keys. */

import { and, eq, preferences } from '@study/db';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

import { makePreferences, providerScope } from './preferences.ts';

/** Private provider credentials share the account's durable generation fence. */
export function makeApiKeyRows(resources: StoreResources) {
  const { db } = resources;
  const { writePreference, replaceGeneration } = makePreferences(resources);

  return {
    /** Every saved API key by provider id. */
    apiKeys(): Record<string, string> {
      return Object.fromEntries(
        db.orm.query.preferences
          .findMany({ where: { scope: providerScope } })
          .sync()
          .map((row) => [row.key, Schema.decodeUnknownSync(Schema.String)(JSON.parse(row.value))])
      );
    },

    /** Save a provider's key, or remove it with `null`. */
    saveApiKey(provider: string, apiKey: string | null) {
      if (apiKey === null)
        db.orm
          .delete(preferences)
          .where(and(eq(preferences.scope, providerScope), eq(preferences.key, provider)))
          .run();
      else writePreference(providerScope, provider, apiKey);

      replaceGeneration();
    }
  };
}
