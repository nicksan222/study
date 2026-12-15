import type { ProjectId } from '../../../../api/ids.ts';
import type { ProjectIcon } from '../../../../projects/entities/project.entity.ts';
import { automaticProjectIcon } from '../../../../projects/entities/project.entity.ts';
import { entityId } from '../../columns.ts';
import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';

export const projects = defineTable({
  role: 'entity',
  projection: 'feature',
  kind: 'project',
  description: 'Projects and their names',
  textColumns: ['name']
})(
  'projects',
  {
    id: entityId<ProjectId>(),
    name: text().notNull(),
    icon: text({ mode: 'json' }).$type<ProjectIcon>().notNull().default(automaticProjectIcon),
    exam_on: text(),
    created_at: integer().$type<bigint>().notNull(),
    updated_at: integer().$type<bigint>().notNull()
  },
  () => [
    check('projects_check_1', sql`length(trim(name)) > 0 AND length(name) <= 100`),
    check('projects_check_2', sql`exam_on IS NULL OR date(exam_on) IS exam_on`)
  ]
);

export const projectsSeeder = defineSeeder(projects);
