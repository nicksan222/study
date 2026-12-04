/** @file Reads and writes the saved ChatGPT account, host identity and credential fence. */

import { and, eq, inArray, preferences } from '@study/db';
import { decodeAccount, encodeAccount } from '@study/server';
import type { Account, StoreResources } from '@study/server';
import { Schema } from 'effect';

import { makePreferences, providerScope, scope } from './preferences.ts';

/** Account row access over one transaction. */
export function makeAccountRows(resources: StoreResources) {
  const { db } = resources;
  const { readPreference, writePreference, replaceGeneration } = makePreferences(resources);

  return {
    /** The saved account, if any. */
    account(): Account | undefined {
      const value = readPreference(scope, 'account');

      return value === undefined ? undefined : decodeAccount(value);
    },

    saveAccount(account: Account) {
      writePreference(scope, 'account', encodeAccount(account));
      replaceGeneration();
    },

    deleteAccount() {
      db.orm
        .delete(preferences)
        .where(and(eq(preferences.scope, scope), eq(preferences.key, 'account')))
        .run();
      replaceGeneration();
    },

    /** The stable host identity, created on first use. */
    ensureHostId() {
      const value = readPreference(scope, 'host-id');

      if (value !== undefined) return Schema.decodeUnknownSync(Schema.String)(value);

      const hostId = `urn:uuid:${crypto.randomUUID()}`;

      db.orm
        .insert(preferences)
        .values({ scope, key: 'host-id', value: JSON.stringify(hostId) })
        .run();

      return hostId;
    },

    credentialGeneration() {
      const value = readPreference(scope, 'credential-generation');

      return value === undefined ? 'initial' : Schema.decodeUnknownSync(Schema.String)(value);
    },

    /** Whether a backup holds no private credentials. */
    backupSanitized() {
      return (
        db.orm.query.preferences
          .findFirst({
            columns: { key: true },
            where: { scope: { in: [scope, providerScope] } }
          })
          .sync() === undefined
      );
    },

    /** Remove every private credential before a backup leaves this host. */
    sanitizeBackup() {
      db.orm
        .delete(preferences)
        .where(inArray(preferences.scope, [scope, providerScope]))
        .run();
    }
  };
}
