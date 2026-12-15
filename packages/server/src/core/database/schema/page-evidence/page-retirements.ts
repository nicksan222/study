import type { PageVersionId } from '../../../../api/ids.ts';
import { defineTable, integer, text } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_versions } from '../pages/page-versions.ts';

/** Explicit body retirement retains version identity and immutable edit outcomes. */

export const page_retirements = defineTable({ role: 'contributes', entity: 'page' })(
  'page_retirements',
  {
    version_id: integer()
      .$type<PageVersionId>()
      .primaryKey()
      .references(() => page_versions.id),
    reason: text({ enum: ['history', 'deletion'] }).notNull(),
    created_at: integer().$type<bigint>().notNull()
  }
);

export const pageRetirementsSeeder = defineSeeder(page_retirements, {
  references: (reference) => ({
    version: reference.required(page_versions, { version_id: 'id' })
  })
});
