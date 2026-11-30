import type { openWebStack } from './stack.ts';

type App = Awaited<ReturnType<typeof openWebStack>>['app'];

/**
 * Makes the real server fail every read of one row until disposed. A connection-local view
 * shadows the table and overflows on that row, so a read that reaches it fails like a damaged
 * database page while the persisted schema and every other row stay readable.
 */
export function failRowReads(app: App, table: 'notes' | 'projects', id: bigint) {
  const database = app.store.db;

  database.exec(
    `CREATE TEMP VIEW ${table} AS SELECT * FROM main.${table}
     WHERE id <> ${id} OR abs(-9223372036854775808)`
  );

  return {
    [Symbol.dispose]() {
      database.exec(`DROP VIEW IF EXISTS temp.${table}`);
    }
  };
}
