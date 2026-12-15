import type {
  ContentSnapshotId,
  PageAnnotationId,
  PageId,
  PageVersionId
} from '../../../../api/ids.ts';
import { requiredIdReference } from '../../columns.ts';
import {
  check,
  defineTable,
  foreignKey,
  integer,
  primaryKey,
  sql,
  text
} from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { content_snapshots } from '../content-snapshots/content-snapshots.ts';
import { page_versions } from '../pages/page-versions.ts';
import { page_annotations } from './page-annotations.ts';

export const page_annotation_revisions = defineTable({
  role: 'contributes',
  entity: 'page'
})(
  'page_annotation_revisions',
  {
    annotation_id: integer().$type<PageAnnotationId>().notNull(),
    revision: integer().$type<bigint>().notNull(),
    page_id: integer().$type<PageId>().notNull(),
    version_id: integer().$type<PageVersionId>().notNull(),
    snapshot_id: requiredIdReference<ContentSnapshotId>(() => content_snapshots.id),
    payload: text().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.annotation_id, t.revision] }),
    foreignKey({
      columns: [t.annotation_id, t.page_id],
      foreignColumns: [page_annotations.id, page_annotations.page_id]
    }),
    foreignKey({
      columns: [t.version_id, t.page_id],
      foreignColumns: [page_versions.id, page_versions.page_id]
    }),
    check('page_annotation_payload', sql`json_valid(${t.payload}) AND ${t.revision}>0`)
  ]
);

export const pageAnnotationRevisionsSeeder = defineSeeder(page_annotation_revisions, {
  references: (reference) => ({
    version: reference.required(
      page_versions,
      { version_id: 'id', page_id: 'page_id', snapshot_id: 'content_snapshot_id' },
      { state: 'published' }
    ),
    snapshot: reference.required(content_snapshots, { snapshot_id: 'id' }),
    annotation: reference.required(page_annotations, { annotation_id: 'id', page_id: 'page_id' })
  }),
  values: ({ annotation, version }) => ({
    revision: 1n,
    payload: JSON.stringify({
      id: String(annotation.id),
      revision: 1,
      target: {
        pageId: String(version.page_id),
        range: { versionId: String(version.id), snapshotId: String(version.content_snapshot_id) }
      }
    })
  })
});
