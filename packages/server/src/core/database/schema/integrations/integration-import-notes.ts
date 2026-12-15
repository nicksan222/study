import type { IntegrationImportId } from '../../../../integrations/entities/integration-import.entity.ts';
import { check, defineTable, primaryKey, sql, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { integration_imports } from './integration-imports.ts';

/** Immutable provider-normalized notes are read independently by each publication activity. */
export const integration_import_notes = defineTable({
  role: 'internal',
  reason: 'Per-note staged transfer input'
})(
  'integration_import_notes',
  {
    import_id: text()
      .notNull()
      .$type<IntegrationImportId>()
      .references(() => integration_imports.id, { onDelete: 'cascade' }),
    key: text().notNull(),
    payload: text().notNull(),
    fingerprint: text().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.import_id, t.key] }),
    check('integration_import_notes_payload_json', sql`json_valid(${t.payload})`)
  ]
);

export const integrationImportNotesSeeder = defineSeeder(integration_import_notes, {
  references: (reference) => ({
    import: reference.required(integration_imports, { import_id: 'id' })
  }),
  values: () => ({ payload: '{}' })
});
