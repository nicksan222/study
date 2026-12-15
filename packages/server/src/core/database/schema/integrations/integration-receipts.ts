import type { NoteId, PageId } from '../../../../api/ids.ts';
import type { IntegrationImportId } from '../../../../integrations/entities/integration-import.entity.ts';
import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { notes } from '../notes/notes.ts';
import { pages } from '../pages/pages.ts';
import { integration_imports } from './integration-imports.ts';

/** Content identities survive deletion of destinations, preventing silent resurrection. */
export const integration_receipts = defineTable({
  role: 'internal',
  reason: 'External item identity and duplicate prevention'
})('integration_receipts', {
  identity: text().primaryKey(),
  fingerprint: text().notNull(),
  import_id: text()
    .notNull()
    .$type<IntegrationImportId>()
    .references(() => integration_imports.id),
  note_id: integer()
    .$type<NoteId>()
    .references(() => notes.id, { onDelete: 'set null' }),
  page_id: integer()
    .$type<PageId>()
    .references(() => pages.id, { onDelete: 'set null' })
});

export const integrationReceiptsSeeder = defineSeeder(integration_receipts, {
  references: (reference) => ({
    import: reference.required(integration_imports, { import_id: 'id' }),
    note: reference.optional(notes, { note_id: 'id' }),
    page: reference.optional(pages, { page_id: 'id' })
  })
});
