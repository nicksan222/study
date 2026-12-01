/** @file Provides shared transaction and persistence helpers for note records. */

import { StudyError } from '@study/contracts';
import type { NoteId } from '@study/contracts';
import { eq } from '@study/db';
import { notes, messages, message_versions } from '@study/db';
import type { StoreResources } from '@study/server';

export function makePersistence({ db }: StoreResources) {
  function requiredNote(id: NoteId) {
    const row = db.orm.select().from(notes).where(eq(notes.id, id)).get();

    if (!row) throw new StudyError('not_found', 'note not found');

    return row;
  }

  function insertSelectedVersion(values: typeof message_versions.$inferInsert) {
    const version = db.orm.insert(message_versions).values(values).returning().get();

    db.orm
      .update(messages)
      .set({ active_version_id: version.id })
      .where(eq(messages.id, values.message_id))
      .run();

    return version;
  }

  return { requiredNote, insertSelectedVersion };
}
