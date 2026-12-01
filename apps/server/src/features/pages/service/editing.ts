/** @file Owns editing within this feature. */

import type * as e from '@study/contracts';
import type * as r from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { atomic } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';
import { Sources } from '#server/features/sources/index';

import { created, edited } from './publication.ts';

export function pageEditingOperations() {
  return {
    updateMetadata: atomic((tx, v: typeof r.metadataSchema.Type) =>
      tx.store(PagesStore).updateMetadata(v)
    ),
    create: atomic((tx, v: typeof e.createSchema.Type) =>
      created(tx, tx.store(PagesStore).create(v))
    ),
    saveInNote: atomic((tx, noteId: NoteId, v: typeof e.saveSchema.Type) => {
      tx.store(PagesStore).page({ noteId, id: v.pageId });

      return edited(tx, tx.store(PagesStore).save(v));
    }),
    save: atomic((tx, v: typeof e.saveSchema.Type) => edited(tx, tx.store(PagesStore).save(v))),
    restore: atomic((tx, v: typeof e.restoreSchema.Type) =>
      edited(tx, tx.store(PagesStore).restore(v))
    ),
    copySource: atomic((tx, v: typeof r.sourceCopySchema.Type) => {
      Sources.extractionInTransaction(tx, v);

      return created(tx, tx.store(PagesStore).copySource(v));
    }),
    archive: atomic((tx, v: typeof r.archiveSchema.Type) => tx.store(PagesStore).archive(v)),
    attachProject: atomic((tx, v: typeof r.projectLinkSchema.Type) =>
      tx.store(PagesStore).attachProject(v)
    ),
    detachProject: atomic((tx, v: typeof r.projectLinkSchema.Type) =>
      tx.store(PagesStore).detachProject(v)
    ),
    attach: atomic((tx, v: typeof r.linkSchema.Type) => tx.store(PagesStore).attach(v)),
    detach: atomic((tx, v: typeof r.linkSchema.Type) => tx.store(PagesStore).detach(v))
  };
}
