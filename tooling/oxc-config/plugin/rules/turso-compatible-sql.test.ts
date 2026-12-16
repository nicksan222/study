import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule, root } from '../test/utils.ts';
import { tursoDivergences } from './turso-compatible-sql.ts';

test.for([
  ['INSERT OR REPLACE INTO t VALUES (1)', 1],
  ['REPLACE INTO t VALUES (1)', 1],
  ['UPDATE OR REPLACE t SET a = 1', 1],
  ['CREATE TABLE t(a INTEGER UNIQUE ON CONFLICT REPLACE)', 1],
  ['CREATE TRIGGER g AFTER INSERT ON t BEGIN REPLACE INTO u VALUES (1); END', 1],
  ['VACUUM', 1],
  ['VACUUM INTO ?', 0],
  ["ATTACH 'x.db' AS other", 1],
  ['CREATE TABLE t(a INTEGER PRIMARY KEY) WITHOUT ROWID', 1],
  ['CREATE TABLE t(a INT, b INT GENERATED ALWAYS AS (a * 2) STORED)', 1],
  ['CREATE TRIGGER g INSTEAD OF INSERT ON v BEGIN SELECT 1; END', 1],
  ['CREATE VIRTUAL TABLE f USING fts5(body)', 1],
  ['SELECT total_changes() AS n', 1],
  ['SELECT changes(), load_extension(?)', 2],
  ["SELECT key FROM json_tree(?, '$.a')", 1],
  ['SELECT fullkey, type, atom FROM json_tree(json_extract(?, ?))', 0],
  ["SELECT replace(a, 'x', 'y') FROM t WHERE a % 3 = 2", 0],
  ['PRAGMA recursive_triggers = ON; PRAGMA main.trusted_schema = OFF', 2],
  ['PRAGMA foreign_key_check', 1],
  ['PRAGMA journal_mode = DELETE', 1],
  ['PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA wal_checkpoint(TRUNCATE)', 0],
  ["SELECT 'INSERT OR REPLACE' /* VACUUM */ FROM t", 0]
] as const)('reports %s %d times', ([text, count], { assert }) => {
  assert.equal(tursoDivergences(text).length, count);
});

test('every migration runs the same on SQLite and Turso', async ({ assert: assertions }) => {
  const assert: UnitAssert = assertions;
  const migrations = new Bun.Glob('packages/server/drizzle/*/migration.sql');
  let scanned = 0;

  for await (const path of migrations.scan(root)) {
    assert.deepEqual(tursoDivergences(await Bun.file(`${root}/${path}`).text()), [], path);
    scanned++;
  }

  assert.ok(scanned > 0);
});

test.for([
  [
    'reports tagged SQL and constant SQL passed to connections',
    {
      'src/bad.ts': `import { sql } from './core/database/index.ts';
sql\`INSERT OR REPLACE INTO t VALUES (\${id})\`;
sqlite.exec('PRAGMA recursive_triggers = ON;');
db.prepare(\`VACUUM\`).run();
orm.get(sql\`SELECT total_changes() AS n\`);`,
      'src/good.ts': `import { sql } from './core/database/index.ts';
sql\`INSERT INTO t VALUES (\${id}) ON CONFLICT(id) DO NOTHING\`;
sqlite.exec('PRAGMA foreign_keys = ON;');
text.replace('a', 'b');
function f(sql) { sql\`VACUUM\`; }`,
      'src/example.test.ts': "sqlite.exec('VACUUM');"
    },
    4
  ]
] as const)('%s', async ([, files, expected], { assert }) => {
  const diagnostics = await lintRule({ assert }, 'turso-compatible-sql', files);

  (assert as UnitAssert).equal(diagnostics.length, expected);
});
