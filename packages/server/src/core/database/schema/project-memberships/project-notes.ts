import type { NoteId, ProjectId } from '../../../../api/ids.ts';
import { defineTable, index, integer, primaryKey } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from '../notes/notes.ts';
import { projects } from '../sources/projects.ts';

export const project_notes = defineTable({ role: 'contributes', entity: 'note' })(
  'project_notes',
  {
    project_id: integer()
      .$type<ProjectId>()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    note_id: integer()
      .$type<NoteId>()
      .notNull()
      .references(() => notes.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.project_id, t.note_id] }),
    index('project_notes_note_idx').on(t.note_id)
  ]
);

export const projectNotesSeeder = defineSeeder(project_notes, {
  references: (reference) => ({
    project: reference.required(projects, { project_id: 'id' }),
    note: reference.required(notes, { note_id: 'id' })
  })
});
