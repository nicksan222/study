/** @file Owns editing within this feature. */

import type * as e from '@study/contracts';
import type * as r from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';
import type { Transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';
import { extractionInTransaction } from '#server/features/sources/index';

import { created, edited } from './publication.ts';

export function createInTransaction(tx: Transaction, v: typeof e.createSchema.Type) {
  return created(tx, tx.store(PagesStore).create(v));
}

export function pageEditingOperations() {
  return {
    updateMetadata: (v: typeof r.metadataSchema.Type) =>
      transaction((tx) => tx.store(PagesStore).updateMetadata(v)),
    create: (v: typeof e.createSchema.Type) => transaction((tx) => createInTransaction(tx, v)),
    saveInNote: (noteId: NoteId, v: typeof e.saveSchema.Type) =>
      transaction((tx) => {
        tx.store(PagesStore).page({ noteId, id: v.pageId });

        return edited(tx, tx.store(PagesStore).save(v));
      }),
    save: (v: typeof e.saveSchema.Type) =>
      transaction((tx) => edited(tx, tx.store(PagesStore).save(v))),
    restore: (v: typeof e.restoreSchema.Type) =>
      transaction((tx) => edited(tx, tx.store(PagesStore).restore(v))),
    copySource: (v: typeof r.sourceCopySchema.Type) =>
      transaction((tx) => {
        extractionInTransaction(tx, v);

        return created(tx, tx.store(PagesStore).copySource(v));
      })
  };
}
