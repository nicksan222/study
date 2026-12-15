import type { ProjectId } from '../../../../api/ids.ts';
import type { IntegrationImportId } from '../../../../integrations/entities/integration-import.entity.ts';
import { check, defineTable, index, integer, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { projects } from '../sources/projects.ts';

/** Validated immutable transfer input and durable import progress; Workflow owns execution. */
export const integration_imports = defineTable({
  role: 'internal',
  reason: 'Staged external imports and publication progress'
})(
  'integration_imports',
  {
    id: text().primaryKey().$type<IntegrationImportId>(),
    provider_id: text().notNull(),
    source_key: text().notNull(),
    project_id: integer()
      .$type<ProjectId>()
      .references(() => projects.id, { onDelete: 'set null' }),
    state: text().notNull(),
    created_at: integer().notNull()
  },
  (t) => [
    check('integration_imports_state_json', sql`json_valid(${t.state})`),
    index('integration_imports_created_idx').on(t.created_at, t.id)
  ]
);

export const integrationImportsSeeder = defineSeeder(integration_imports, {
  references: (reference) => ({
    project: reference.optional(projects, { project_id: 'id' })
  }),
  values: () => ({ state: '{}' })
});
