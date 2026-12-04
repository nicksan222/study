/** @file Reads and writes which theme the user selected. */

import { preferences } from '@study/db';
import type { StoreResources } from '@study/server';

/** Selected-theme preference access over one transaction. */
export function makeSelectionRows({ db }: StoreResources) {
  return {
    selected(): string | null {
      const row = db.orm.query.preferences
        .findFirst({ where: { scope: 'theme', key: 'selected' } })
        .sync();
      const value: unknown = row ? JSON.parse(row.value) : null;

      return typeof value === 'string' ? value : null;
    },

    select(id: string | null) {
      const value = JSON.stringify(id);

      db.orm
        .insert(preferences)
        .values({ scope: 'theme', key: 'selected', value })
        .onConflictDoUpdate({ target: [preferences.scope, preferences.key], set: { value } })
        .run();
    }
  };
}
