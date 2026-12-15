import type { ProjectId, SourceId } from '../../../../api/ids.ts';
import { bytes, entityId } from '../../columns.ts';
import { check, defineTable, index, integer, sql, text } from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { codes_source_kind } from '../codes/codes-source-kind.ts';
import { codes_source_origin } from '../codes/codes-source-origin.ts';
import { projects } from './projects.ts';

export const sources = defineTable({
  role: 'entity',
  projection: 'feature',
  kind: 'source',
  description: 'Imported sources and their metadata',
  textColumns: ['name']
})(
  'sources',
  {
    id: entityId<SourceId>(),
    project_id: integer()
      .$type<ProjectId>()
      .references((): AnySQLiteColumn => projects.id, { onDelete: 'set null' }),
    origin: text({ enum: codes_source_origin.code.enumValues })
      .notNull()
      .references((): AnySQLiteColumn => codes_source_origin.code, {
        onDelete: 'no action'
      }),
    kind: text({ enum: codes_source_kind.code.enumValues })
      .notNull()
      .references((): AnySQLiteColumn => codes_source_kind.code, {
        onDelete: 'no action'
      }),
    mime: text().notNull(),
    name: text().notNull(),
    size_bytes: integer().$type<bigint>().notNull(),
    sha256: bytes().notNull(),
    uri: text(),
    created_at: integer().$type<bigint>().notNull()
  },
  (t) => [
    index('sources_sha256_idx').on(t.sha256),
    index('sources_project_idx').on(t.project_id),
    check('sources_check_1', sql`length(mime) > 0`),
    check('sources_check_2', sql`length(trim(name)) > 0`),
    check('sources_check_3', sql`size_bytes BETWEEN 1 AND 536870912`),
    check('sources_check_4', sql`length(sha256) = 32`),
    check('sources_check_5', sql`uri IS NULL OR length(uri) > 0`)
  ]
);

const seededText = new TextEncoder().encode('Source text');

export const sourcesSeeder = defineSeeder(sources, {
  references: (reference) => ({ project: reference.optional(projects, { project_id: 'id' }) }),
  // sha256 holds 32 bytes and size_bytes counts the stored bytes.
  values: () => ({
    origin: 'attachment' as const,
    kind: 'text' as const,
    mime: 'text/plain',
    size_bytes: BigInt(seededText.length),
    sha256: new Bun.CryptoHasher('sha256').update(seededText).digest()
  })
});
