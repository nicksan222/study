import type { NoteId } from '../../../../api/ids.ts';
import { integer } from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { notes } from './notes.ts';

export function noteReference() {
  return integer()
    .$type<NoteId>()
    .notNull()
    .references((): AnySQLiteColumn => notes.id, { onDelete: 'cascade' });
}
