/** @file Reads and writes settings as JSON values grouped by preference scope. */

import type { JsonValue } from '@study/contracts';
import { eq, preferences } from '@study/db';
import type { StoreResources } from '@study/server';
import { Schema } from 'effect';

/** The preference scopes this feature owns. */
export type PreferenceScope =
  | 'agent-rules'
  | 'app'
  | 'appearance'
  | 'concurrency'
  | 'llm'
  | 'material'
  | 'quiz'
  | 'review'
  | 'voice'
  | 'workspace';

export type Preferences = Record<string, JsonValue>;

const decodeJson = Schema.decodeUnknownSync(Schema.MutableJson);

/** Upsert one encoded preference. */
export function writePreference(
  db: StoreResources['db'],
  scope: string,
  key: string,
  value: string
) {
  db.orm
    .insert(preferences)
    .values({ scope, key, value })
    .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value } })
    .run();
}

/** Preference scope access over one transaction. */
export function makePreferenceRows({ db }: StoreResources) {
  return {
    /** Every saved key of a scope; values are untrusted JSON text. */
    preference(scope: PreferenceScope): Preferences {
      return Object.fromEntries(
        db.orm.query.preferences
          .findMany({ where: { scope } })
          .sync()
          .map((row) => [row.key, decodeJson(JSON.parse(row.value))])
      );
    },

    /** Save a validated record as the whole scope, removing keys it no longer has. */
    replacePreferences(scope: PreferenceScope, value: object) {
      db.orm.delete(preferences).where(eq(preferences.scope, scope)).run();

      for (const [key, setting] of Object.entries(value))
        db.orm
          .insert(preferences)
          .values({ scope, key, value: JSON.stringify(setting) })
          .run();
    },

    /** Save only the keys a validated patch defines. */
    patchPreferences(scope: PreferenceScope, value: object) {
      for (const [key, setting] of Object.entries(value))
        if (setting !== undefined) writePreference(db, scope, key, JSON.stringify(setting));
    }
  };
}
