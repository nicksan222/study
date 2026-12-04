/** @file Proves the database answers a read. */

import type { StoreResources } from '@study/server';

/** Health row access over one transaction. */
export function makeHealthRows({ db }: StoreResources) {
  return {
    health() {
      db.orm.query.projects.findFirst({ columns: { id: true } }).sync();

      return true;
    }
  };
}
