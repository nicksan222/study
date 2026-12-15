import type { PageId, ProjectId } from '../../../../api/ids.ts';
import { defineTable, index, integer, primaryKey } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { projects } from '../sources/projects.ts';
import { pages } from './pages.ts';

/** Organizational links do not own output lifetime or provide generation provenance. */
export const project_pages = defineTable({ role: 'contributes', entity: 'page' })(
  'project_pages',
  {
    project_id: integer()
      .$type<ProjectId>()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    page_id: integer()
      .$type<PageId>()
      .notNull()
      .references(() => pages.id, { onDelete: 'cascade' })
  },
  (t) => [
    primaryKey({ columns: [t.project_id, t.page_id] }),
    index('project_pages_page_idx').on(t.page_id)
  ]
);

export const projectPagesSeeder = defineSeeder(project_pages, {
  references: (reference) => ({
    project: reference.required(projects, { project_id: 'id' }),
    page: reference.required(pages, { page_id: 'id' })
  })
});
