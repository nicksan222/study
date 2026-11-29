/** @file Saves a page after verifying its note membership. */

import type * as e from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { transaction } from '@study/server';

import { PagesStore } from '#server/features/pages/store/index';

import { edited } from './publication.ts';

export function saveInNote(noteId: NoteId, v: typeof e.saveSchema.Type) {
  return transaction((tx) => {
    tx.store(PagesStore).page({ noteId, id: v.pageId });

    return edited(tx, tx.store(PagesStore).save(v));
  });
}
