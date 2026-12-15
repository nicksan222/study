import type { PageId } from '../../../../api/ids.ts';
import { libraryContentColumns } from '../../column-types.ts';
import { entityId } from '../../columns.ts';
import { check, defineTable, sql, uniqueIndex } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';

/** Authored output identity, independent of sources, notes and learning materials. */
export const pages = defineTable({
  role: 'entity',
  projection: 'feature',
  kind: 'page',
  description: 'Published authored pages and their blocks',
  textColumns: ['title', 'description']
})(
  'pages',
  {
    id: entityId<PageId>(),
    ...libraryContentColumns()
  },
  (t) => [
    uniqueIndex('pages_create_key_unique').on(t.create_key),
    check('pages_title_check', sql`length(trim(${t.title})) BETWEEN 1 AND 200`),
    check(
      'pages_description_check',
      sql`${t.description} IS NULL OR length(${t.description}) <= 240`
    ),
    check(
      'pages_creation_check',
      sql`(${t.create_key} IS NULL AND ${t.creation_intent} IS NULL) OR (length(${t.create_key}) BETWEEN 1 AND 200 AND json_valid(${t.creation_intent}))`
    ),
    check(
      'pages_times_check',
      sql`${t.id} > 0 AND typeof(${t.created_at}) = 'integer' AND ${t.created_at} >= 0 AND typeof(${t.updated_at}) = 'integer' AND ${t.updated_at} >= ${t.created_at} AND (${t.archived_at} IS NULL OR (typeof(${t.archived_at}) = 'integer' AND ${t.archived_at} >= ${t.created_at}))`
    )
  ]
);

export const pagesSeeder = defineSeeder(pages);
