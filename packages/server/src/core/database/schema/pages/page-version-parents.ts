import type { PageId, PageVersionId } from '../../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  primaryKey,
  sql
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { page_versions } from './page-versions.ts';

export const page_version_parents = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'page_version_parents',
  {
    version_id: integer().$type<PageVersionId>().notNull(),
    parent_version_id: integer().$type<PageVersionId>().notNull(),
    page_id: integer().$type<PageId>().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.version_id, t.parent_version_id] }),
    foreignKey({
      columns: [t.version_id, t.page_id],
      foreignColumns: [page_versions.id, page_versions.page_id]
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.parent_version_id, t.page_id],
      foreignColumns: [page_versions.id, page_versions.page_id]
    }),
    index('page_version_parents_parent_idx').on(t.parent_version_id, t.version_id),
    check('page_version_parents_distinct_check', sql`${t.version_id} != ${t.parent_version_id}`)
  ]
);

export const pageVersionParentsSeeder = defineSeeder(page_version_parents, {
  references: (reference) => ({
    parentVersion: reference.required(
      page_versions,
      { parent_version_id: 'id', page_id: 'page_id' },
      { state: 'published' }
    ),
    version: reference.required(
      page_versions,
      { version_id: 'id', page_id: 'page_id' },
      { claims: true }
    )
  })
});
