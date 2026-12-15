import type { ContentSnapshotId, PageId, PageVersionId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import {
  check,
  defineTable,
  desc,
  index,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { content_snapshots } from '../content-snapshots/content-snapshots.ts';
import { pages } from './pages.ts';

/** A version owns exactly one canonical snapshot; publication seals both together. */
export const page_versions = defineTable({ role: 'contributes', entity: 'page' })(
  'page_versions',
  {
    id: entityId<PageVersionId>(),
    page_id: integer()
      .$type<PageId>()
      .notNull()
      .references(() => pages.id),
    number: integer().$type<bigint>().notNull(),
    status: text({ enum: ['draft', 'published'] })
      .notNull()
      .default('draft'),
    operation: text({ enum: ['original', 'edit', 'summarize', 'translate', 'generate', 'restore'] })
      .notNull()
      .default('original'),
    creator: text({ enum: ['user', 'agent'] })
      .notNull()
      .default('user'),
    content_snapshot_id: integer()
      .$type<ContentSnapshotId>()
      .notNull()
      .references(() => content_snapshots.id),
    instruction: text(),
    language: text(),
    created_at: integer().$type<bigint>().notNull(),
    published_at: integer().$type<bigint>()
  },
  (t) => [
    uniqueIndex('page_versions_number_unique').on(t.page_id, t.number),
    uniqueIndex('page_versions_owner_unique').on(t.id, t.page_id),
    uniqueIndex('page_versions_content_unique').on(t.content_snapshot_id),
    index('page_versions_heads_idx').on(t.page_id, t.status, desc(t.number)),
    check(
      'page_versions_identity_check',
      sql`${t.id} > 0 AND typeof(${t.number}) = 'integer' AND ${t.number} > 0`
    ),
    check(
      'page_versions_status_check',
      sql`${t.status} IN ('draft','published') AND ((${t.status} = 'published') = (${t.published_at} IS NOT NULL))`
    ),
    check(
      'page_versions_operation_check',
      sql`${t.operation} IN ('original','edit','summarize','translate','generate','restore')`
    ),
    check('page_versions_creator_check', sql`${t.creator} IN ('user','agent')`),
    check(
      'page_versions_language_check',
      sql`${t.language} IS NULL OR length(trim(${t.language})) BETWEEN 1 AND 64`
    ),
    check(
      'page_versions_instruction_check',
      sql`${t.instruction} IS NULL OR length(trim(${t.instruction})) BETWEEN 1 AND 100000`
    ),
    check(
      'page_versions_times_check',
      sql`typeof(${t.created_at}) = 'integer' AND ${t.created_at} >= 0 AND (${t.published_at} IS NULL OR (typeof(${t.published_at}) = 'integer' AND ${t.published_at} >= ${t.created_at}))`
    )
  ]
);

export const pageVersionsSeeder = defineSeeder(page_versions, {
  references: (reference) => ({
    page: reference.required(pages, { page_id: 'id' }),
    contentSnapshot: reference.required(content_snapshots, { content_snapshot_id: 'id' })
  }),
  states: {
    published: { set: { status: 'published', published_at: 1n } },
    // Published with a citation of one of its inputs.
    cited: { set: { status: 'published', published_at: 1n } }
  }
});
