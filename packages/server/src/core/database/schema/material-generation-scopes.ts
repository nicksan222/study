import type { ProjectId } from '../../../api/ids.ts';
import { sqliteBoolean } from '../column-types.ts';
import { check, defineTable, integer, sql, text } from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';
import { projects } from './sources/projects.ts';

export const material_generation_scopes = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'material_generation_scopes',
  {
    id: text().primaryKey(),
    project_id: integer()
      .$type<ProjectId>()
      .notNull()
      .references(() => projects.id, { onDelete: 'cascade' }),
    enabled: sqliteBoolean().notNull(),
    created_at: integer().$type<bigint>().notNull(),
    updated_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    check(
      'material_generation_scope_values',
      sql`length(${t.id}) > 0 AND ${t.enabled} IN (0, 1) AND ${t.created_at} >= 0 AND ${t.updated_at} >= ${t.created_at}`
    )
  ]
);

export const materialGenerationScopesSeeder = defineSeeder(material_generation_scopes, {
  references: (reference) => ({
    project: reference.required(projects, { project_id: 'id' })
  })
});
