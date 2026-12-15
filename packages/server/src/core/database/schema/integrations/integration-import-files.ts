import type { SourceId } from '../../../../api/ids.ts';
import type { IntegrationImportId } from '../../../../integrations/entities/integration-import.entity.ts';
import { defineTable, integer, primaryKey, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { sources } from '../sources/sources.ts';
import { integration_imports } from './integration-imports.ts';

/** Original bytes are staged once; shared attachments reuse their published Source identity. */
export const integration_import_files = defineTable({
  role: 'internal',
  reason: 'Original external file snapshots and shared source receipts'
})(
  'integration_import_files',
  {
    import_id: text()
      .notNull()
      .$type<IntegrationImportId>()
      .references(() => integration_imports.id, { onDelete: 'cascade' }),
    path: text().notNull(),
    content: text().notNull(),
    source_id: integer()
      .$type<SourceId>()
      .references(() => sources.id, { onDelete: 'set null' })
  },
  (t) => [primaryKey({ columns: [t.import_id, t.path] })]
);

export const integrationImportFilesSeeder = defineSeeder(integration_import_files, {
  references: (reference) => ({
    import: reference.required(integration_imports, { import_id: 'id' }),
    source: reference.optional(sources, { source_id: 'id' })
  })
});
