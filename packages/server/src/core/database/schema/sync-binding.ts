import { defineSeeder } from '../seeder.ts';
import { check, defineTable, integer, sql, text } from './shared.ts';

export const syncBinding = defineTable({
  role: 'internal',
  reason: 'The remote database this library replicates with and its access token'
})(
  'sync_binding',
  {
    id: integer().primaryKey(),
    provider: text({ enum: ['turso'] }).notNull(),
    url: text().notNull(),
    token: text().notNull(),
    database_name: text().notNull()
  },
  () => [
    check('sync_binding_singleton', sql`id = 1`),
    check('sync_binding_provider', sql`provider IN ('turso')`)
  ]
);

export const syncBindingSeeder = defineSeeder(syncBinding, {
  values: () => ({
    id: 1,
    provider: 'turso' as const,
    url: 'libsql://library.example.turso.io',
    token: 'token',
    database_name: 'library'
  })
});
