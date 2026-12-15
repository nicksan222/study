import type { ContentSnapshotId, PageVersionId, SourceId, VersionId } from '../../../../api/ids.ts';
import { entityId } from '../../columns.ts';
import {
  check,
  defineTable,
  foreignKey,
  integer,
  sql,
  text,
  uniqueIndex
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { content_snapshots } from '../content-snapshots/content-snapshots.ts';
import { message_versions } from '../notes/message-versions.ts';
import { page_versions } from '../pages/page-versions.ts';
import { source_extraction_revisions } from '../source-processing/source-extraction-revisions.ts';
import { source_snapshots } from '../source-processing/source-snapshots.ts';
import { page_generation_requests } from './page-generation-requests.ts';

/** Exactly one authored version, source revision or original message version. */
export const page_inputs = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'page_inputs',
  {
    id: entityId<bigint>(),
    version_id: integer()
      .$type<PageVersionId>()
      .references(() => page_versions.id),
    request_id: text().references(() => page_generation_requests.id),
    position: integer().$type<bigint>().notNull(),
    page_version_id: integer()
      .$type<PageVersionId>()
      .references(() => page_versions.id),
    source_id: integer().$type<SourceId>(),
    source_revision: integer().$type<bigint>(),
    source_snapshot_id: integer()
      .$type<ContentSnapshotId>()
      .references(() => content_snapshots.id),
    message_version_id: integer()
      .$type<VersionId>()
      .references(() => message_versions.id, { onDelete: 'set null' }),
    exact_message_version_id: integer().$type<VersionId>()
  },
  (t) => [
    uniqueIndex('page_inputs_owner').on(t.id, t.version_id),
    uniqueIndex('page_inputs_version_position').on(t.version_id, t.position),
    uniqueIndex('page_inputs_request_position').on(t.request_id, t.position),
    foreignKey({
      columns: [t.source_id, t.source_revision],
      foreignColumns: [source_snapshots.source_id, source_snapshots.revision]
    }),
    foreignKey({
      columns: [t.source_id, t.source_revision, t.source_snapshot_id],
      foreignColumns: [
        source_extraction_revisions.source_id,
        source_extraction_revisions.revision,
        source_extraction_revisions.snapshot_id
      ]
    }),
    check(
      'page_inputs_exact_target',
      sql`(${t.version_id} IS NOT NULL) != (${t.request_id} IS NOT NULL) AND ${t.position}>=0 AND
 ((${t.page_version_id} IS NOT NULL)+(${t.source_id} IS NOT NULL)+(${t.exact_message_version_id} IS NOT NULL))=1 AND
 ((${t.source_id} IS NULL)=(${t.source_revision} IS NULL)) AND (${t.source_snapshot_id} IS NULL OR ${t.source_id} IS NOT NULL) AND (${t.source_revision} IS NULL OR ${t.source_revision}>0) AND (${t.message_version_id} IS NULL OR ${t.message_version_id}=${t.exact_message_version_id})`
    )
  ]
);

export const pageInputsSeeder = defineSeeder(page_inputs, {
  references: (reference) => ({
    // A draft's input, so no receipt or proposal has retained the version yet.
    version: reference.optional(page_versions, { version_id: 'id' }, { claims: true }),
    request: reference.optional(page_generation_requests, { request_id: 'id' }),
    pageVersion: reference.optional(
      page_versions,
      { page_version_id: 'id' },
      { state: 'published' }
    ),
    sourceSnapshot: reference.optional(content_snapshots, { source_snapshot_id: 'id' }),
    messageVersion: reference.optional(message_versions, { message_version_id: 'id' }),
    source: reference.optional(source_snapshots, {
      source_id: 'source_id',
      source_revision: 'revision'
    }),
    sourceExtractionRevisions: reference.optional(source_extraction_revisions, {
      source_id: 'source_id',
      source_revision: 'revision',
      source_snapshot_id: 'snapshot_id'
    })
  }),
  oneOf: [
    ['version', 'request'],
    ['pageVersion', 'source', 'messageVersion']
  ],
  completes: [{ reference: 'version', state: 'cited' }]
});
