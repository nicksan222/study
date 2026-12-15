import type { PageVersionId } from '../../../../api/ids.ts';
import { defineTable, integer, primaryKey, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { note_run_contexts } from '../notes/note-run-contexts.ts';
import { page_versions } from '../pages/page-versions.ts';

/** Exact captures pin inputs until the owning private capture is explicitly retired. */
export const note_context_pages = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'note_context_pages',
  {
    request_id: text()
      .notNull()
      .references(() => note_run_contexts.request_id, { onDelete: 'cascade' }),
    version_id: integer()
      .$type<PageVersionId>()
      .notNull()
      .references(() => page_versions.id)
  },
  (t) => [primaryKey({ columns: [t.request_id, t.version_id] })]
);

export const noteContextPagesSeeder = defineSeeder(note_context_pages, {
  references: (reference) => ({
    request: reference.required(note_run_contexts, { request_id: 'request_id' }),
    version: reference.required(page_versions, { version_id: 'id' })
  })
});
