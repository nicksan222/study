/** @file Lists authored pages and paginates their version histories. */

import { useStore } from '@study/server';

import { PageVersionsStore, PagesStore } from '#server/features/pages/store/index';

export function* pageListingOperations() {
  const { count, pages } = yield* useStore(PagesStore);
  const { versions } = yield* useStore(PageVersionsStore);

  return { count, pages, versions };
}
