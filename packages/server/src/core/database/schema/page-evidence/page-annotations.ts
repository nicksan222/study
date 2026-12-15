import type { PageAnnotationId, PageId } from '../../../../api/ids.ts';
import { entityId, requiredIdReference } from '../../columns.ts';
import { check, defineTable, integer, sql, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { pages } from '../pages/pages.ts';

export const page_annotations = defineTable({ role: 'contributes', entity: 'page' })(
  'page_annotations',
  {
    id: entityId<PageAnnotationId>(),
    page_id: requiredIdReference<PageId>(() => pages.id),
    revision: integer().$type<bigint>().notNull()
  },
  (t) => [
    uniqueIndex('page_annotations_owner').on(t.id, t.page_id),
    check('page_annotations_revision', sql`${t.revision}>0`)
  ]
);

export const pageAnnotationsSeeder = defineSeeder(page_annotations, {
  references: (reference) => ({
    page: reference.required(pages, { page_id: 'id' })
  }),
  values: () => ({ revision: 1n })
});
