import type { ContentSnapshotId, SourceId, PageVersionId } from '../../api/ids.ts';
import type { ContentInput } from '../../api/inputs.ts';
import { page_versions } from './schema/pages/page-versions.ts';
import { check, foreignKey, integer, primaryKey, sql, text } from './schema/shared.ts';
import type { AnySQLiteColumn } from './schema/shared.ts';
import { source_extraction_revisions } from './schema/source-processing/source-extraction-revisions.ts';

/** One normalized exact readable-input shape across durable learning owners. */
export function exactContentInputColumns() {
  return {
    page_version_id: integer()
      .$type<PageVersionId>()
      .references(() => page_versions.id),
    note_context_id: text(),
    source_id: integer().$type<SourceId>(),
    source_revision: integer().$type<bigint>(),
    source_snapshot_id: integer().$type<ContentSnapshotId>()
  };
}

/** Maps an exact readable content reference to its normalized columns. */
export function contentInputColumns(input: ContentInput) {
  return {
    page_version_id: input.kind === 'page' ? input.versionId : null,
    note_context_id: input.kind === 'note' ? input.contextId : null,
    source_id: input.kind === 'source' ? input.sourceId : null,
    source_revision: input.kind === 'source' ? input.revision : null,
    source_snapshot_id: input.kind === 'source' ? input.snapshotId : null
  };
}

export function exactContentInputConstraints(t: {
  page_version_id: AnySQLiteColumn;
  note_context_id: AnySQLiteColumn;
  source_id: AnySQLiteColumn;
  source_revision: AnySQLiteColumn;
  source_snapshot_id: AnySQLiteColumn;
}) {
  return [
    foreignKey({
      columns: [t.source_id, t.source_revision, t.source_snapshot_id],
      foreignColumns: [
        source_extraction_revisions.source_id,
        source_extraction_revisions.revision,
        source_extraction_revisions.snapshot_id
      ]
    }),
    check(
      'exact_content_input_reference',
      sql`(
        (${t.page_version_id} IS NOT NULL AND ${t.note_context_id} IS NULL AND ${t.source_id} IS NULL AND ${t.source_revision} IS NULL AND ${t.source_snapshot_id} IS NULL)
        OR (${t.page_version_id} IS NULL AND ${t.note_context_id} IS NULL AND ${t.source_id} IS NOT NULL AND ${t.source_revision}>0 AND ${t.source_snapshot_id} IS NOT NULL)
        OR (${t.page_version_id} IS NULL AND ${t.note_context_id} IS NOT NULL AND ${t.source_id} IS NULL AND ${t.source_revision} IS NULL AND ${t.source_snapshot_id} IS NULL)
      )`
    )
  ];
}

/** Citation payload columns shared by exact authored and learning evidence owners. */
export function exactCitationColumns() {
  return {
    marker: integer().$type<bigint>().notNull(),
    input_id: integer().$type<bigint>().notNull(),
    anchor: text().notNull(),
    target: text(),
    quote: text().notNull()
  };
}

/** Composite citation ownership shares the same exact version and input tuple. */
export function exactCitationConstraints(
  t: { version_id: AnySQLiteColumn; marker: AnySQLiteColumn; input_id: AnySQLiteColumn },
  input: { id: AnySQLiteColumn; version_id: AnySQLiteColumn },
  cascade = false
) {
  const owner = foreignKey({
    columns: [t.input_id, t.version_id],
    foreignColumns: [input.id, input.version_id]
  });

  if (cascade) owner.onDelete('cascade');

  return [primaryKey({ columns: [t.version_id, t.marker] }), owner];
}
