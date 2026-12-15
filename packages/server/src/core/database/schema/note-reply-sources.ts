import type { ContentSnapshotId, PartId, SourceId } from '../../../api/ids.ts';
import {
  check,
  defineTable,
  foreignKey,
  index,
  integer,
  primaryKey,
  sql,
  text
} from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';
import { note_reply_requests } from './notes/note-reply-requests.ts';
import { source_extraction_revisions } from './source-processing/source-extraction-revisions.ts';
import { source_snapshots } from './source-processing/source-snapshots.ts';

export const note_reply_sources = defineTable({
  role: 'internal',
  reason: 'Private operational state outside searchable published content'
})(
  'note_reply_sources',
  {
    request_id: text()
      .notNull()
      .references(() => note_reply_requests.request_id, { onDelete: 'cascade' }),
    part_id: integer().$type<PartId>().notNull(),
    source_id: integer().$type<SourceId>().notNull(),
    revision: integer().$type<bigint>().notNull(),
    snapshot_id: integer().$type<ContentSnapshotId>()
  },
  (t) => [
    primaryKey({ columns: [t.request_id, t.part_id] }),
    foreignKey({
      columns: [t.source_id, t.revision],
      foreignColumns: [source_snapshots.source_id, source_snapshots.revision]
    }),
    foreignKey({
      columns: [t.source_id, t.revision, t.snapshot_id],
      foreignColumns: [
        source_extraction_revisions.source_id,
        source_extraction_revisions.revision,
        source_extraction_revisions.snapshot_id
      ]
    }),
    index('note_reply_sources_revision').on(t.source_id, t.revision),
    index('note_reply_sources_snapshot').on(t.snapshot_id),
    check('note_reply_source_identity', sql`${t.part_id}>0 AND ${t.revision}>0`)
  ]
);

export const noteReplySourcesSeeder = defineSeeder(note_reply_sources, {
  references: (reference) => ({
    source: reference.required(source_snapshots, { source_id: 'source_id', revision: 'revision' }),
    request: reference.required(
      note_reply_requests,
      { request_id: 'request_id' },
      { claims: true }
    ),
    sourceExtractionRevisions: reference.optional(source_extraction_revisions, {
      source_id: 'source_id',
      revision: 'revision',
      snapshot_id: 'snapshot_id'
    })
  }),
  // The request captured the source as a pending attachment of its first part.
  align: ({ source }) => ({
    request: source && {
      snapshot: JSON.stringify({
        pendingAttachments: [
          { partId: 1, sourceId: String(source.source_id), inputRevision: Number(source.revision) }
        ]
      })
    }
  }),
  values: () => ({ part_id: 1n as PartId })
});
