/** @file Archives pages and manages their note and project links. */

import type * as r from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

export function archiveNoteInTransaction(
  tx: Transaction,
  v: typeof r.linkSchema.Type & { archivedAt: bigint | null }
) {
  return tx.store(PagesStore).archiveNote(v);
}

export function attachInTransaction(tx: Transaction, v: typeof r.linkSchema.Type) {
  return tx.store(PagesStore).attach(v);
}

export function pageMembershipOperations() {
  return {
    archive: (v: typeof r.archiveSchema.Type) =>
      transaction((tx) => tx.store(PagesStore).archive(v)),
    attachProject: (v: typeof r.projectLinkSchema.Type) =>
      transaction((tx) => tx.store(PagesStore).attachProject(v)),
    detachProject: (v: typeof r.projectLinkSchema.Type) =>
      transaction((tx) => tx.store(PagesStore).detachProject(v)),
    attach: (v: typeof r.linkSchema.Type) => transaction((tx) => attachInTransaction(tx, v)),
    detach: (v: typeof r.linkSchema.Type) => transaction((tx) => tx.store(PagesStore).detach(v))
  };
}
