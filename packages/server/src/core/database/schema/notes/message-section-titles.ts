import type { VersionId } from '../../../../api/ids.ts';
import { check, defineTable, integer, sql, text } from '../../schema-builder.ts';
import type { AnySQLiteColumn } from '../../schema-builder.ts';
import { defineSeeder } from '../../seeder.ts';
import { message_versions } from './message-versions.ts';

/** Generated navigation metadata is version-bound and removed with its content. */
export const message_section_titles = defineTable({ role: 'contributes', entity: 'message' })(
  'message_section_titles',
  {
    version_id: integer()
      .$type<VersionId>()
      .primaryKey()
      .references((): AnySQLiteColumn => message_versions.id, { onDelete: 'cascade' }),
    title: text().notNull()
  },
  (t) => [
    check(
      'message_section_titles_title_check',
      sql`length(trim(${t.title})) > 0 AND length(${t.title}) <= 80`
    )
  ]
);

export const messageSectionTitlesSeeder = defineSeeder(message_section_titles, {
  references: (reference) => ({
    version: reference.required(message_versions, { version_id: 'id' })
  })
});
