/** Bundles the Drizzle migration folder as data, so the server applies it without a filesystem. */
import { readMigrationFiles } from 'drizzle-orm/migrator';

const server = new URL('../../../packages/server/', import.meta.url);

const migrations = readMigrationFiles({
  migrationsFolder: Bun.fileURLToPath(new URL('drizzle', server))
});

await Bun.write(
  new URL('src/core/database/generated/migrations.json', server),
  JSON.stringify(migrations, null, 2)
);
