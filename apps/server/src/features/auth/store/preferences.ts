/** @file Reads and writes private auth preferences and the credential generation fence. */

import { preferences } from '@study/db';
import type { StoreResources } from '@study/server';

export const scope = 'private.chatgpt';

export const providerScope = 'private.ai-providers';

/** Private preference access shared by the auth row factories. */
export function makePreferences({ db }: StoreResources) {
  function writePreference(group: string, key: string, value: unknown) {
    const text = JSON.stringify(value);

    db.orm
      .insert(preferences)
      .values({ scope: group, key, value: text })
      .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value: text } })
      .run();
  }

  return {
    /** One private preference value; its JSON text is untrusted until decoded. */
    readPreference(group: string, key: string) {
      const row = db.orm.query.preferences.findFirst({ where: { scope: group, key } }).sync();

      return row && (JSON.parse(row.value) as unknown);
    },

    writePreference,

    /** Rotates the durable fence that invalidates credentials read before an account change. */
    replaceGeneration() {
      writePreference(scope, 'credential-generation', crypto.randomUUID());
    }
  };
}
