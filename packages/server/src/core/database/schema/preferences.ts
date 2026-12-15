import { check, defineTable, primaryKey, sql, text } from '../schema-builder.ts';
import { defineSeeder } from '../seeder.ts';

export const preferences = defineTable({
  role: 'internal',
  reason: 'Private preferences and authentication configuration'
})(
  'preferences',
  {
    scope: text().notNull(),
    key: text().notNull(),
    value: text().notNull()
  },
  (t) => [
    primaryKey({ columns: [t.scope, t.key] }),
    check('preferences_check_1', sql`json_valid(value)`)
  ]
);

export const preferencesSeeder = defineSeeder(preferences, {
  values: () => ({ scope: 'workspace', key: 'defaultExportFormat', value: '"aid_json"' })
});
