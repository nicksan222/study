import type { PageId } from '../../../../api/ids.ts';
import { defineTable, integer } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { pages } from '../pages/pages.ts';

export const page_deletions = defineTable({ role: 'contributes', entity: 'page' })(
  'page_deletions',
  {
    page_id: integer()
      .$type<PageId>()
      .primaryKey()
      .references(() => pages.id),
    created_at: integer().$type<bigint>().notNull()
  }
);

export const pageDeletionsSeeder = defineSeeder(page_deletions, {
  references: (reference) => ({
    page: reference.required(pages, { page_id: 'id' })
  })
});
