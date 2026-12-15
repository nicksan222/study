import type { ProjectId, SourceId } from '../../../../api/ids.ts';
import { defineTable, index, integer, primaryKey } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { projects } from '../sources/projects.ts';
import { sources } from '../sources/sources.ts';

/** Additional subject visibility for original files, independent of their provenance. */
export const project_sources = defineTable({ role: 'contributes', entity: 'source' })(
  'project_sources',
  {
    project_id: integer()
      .$type<ProjectId>()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    source_id: integer()
      .$type<SourceId>()
      .notNull()
      .references(() => sources.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.project_id, t.source_id] }),
    index('project_sources_source_idx').on(t.source_id)
  ]
);

export const projectSourcesSeeder = defineSeeder(project_sources, {
  references: (reference) => ({
    project: reference.required(projects, { project_id: 'id' }),
    source: reference.required(sources, { source_id: 'id' })
  })
});
