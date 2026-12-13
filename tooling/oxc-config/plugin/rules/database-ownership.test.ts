import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test('database connection and schema factories stay with their owners', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'database-ownership',
    {
      'packages/server/src/core/database/turso.ts':
        "import { migrateAsync } from 'drizzle-orm/sqlite-core';\nimport { migrateSync } from 'drizzle-orm/sqlite-core';\n",
      'packages/server/src/core-migrate.ts':
        "import { migrateSync } from 'drizzle-orm/sqlite-core';\n",
      'packages/server/src/core/database/schema/namespace.ts':
        "import * as core from 'drizzle-orm/sqlite-core';\n",
      'packages/server/src/core/database/schema/dynamic.ts':
        "const core = import('drizzle-orm/sqlite-core');\n",
      'packages/server/src/core/database/schema/migrate.ts':
        "import { migrateSync } from 'drizzle-orm/sqlite-core';\n",
      'packages/server/src/core/database/schema/leak.ts':
        "import { sqliteTable as table } from 'drizzle-orm/sqlite-core';\nexport { table };\n",
      'packages/server/src/core/database/db.ts': `import { Database } from 'bun:sqlite';

export { Database };

export { migrateSync as expose } from 'drizzle-orm/sqlite-core';

import { migrateAsync as run } from 'drizzle-orm/sqlite-core';

export { run };

import { drizzle } from 'drizzle-orm/bun-sqlite';

import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

`,
      'packages/server/src/core/database/schema/items.ts':
        "import { sqliteTable as table, sqliteView } from 'drizzle-orm/sqlite-core';\n",
      'packages/server/drizzle.config.ts': "import { defineConfig } from 'drizzle-kit';\n",
      'packages/server/src/good.ts': `import { eq, sql } from 'drizzle-orm';

import type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';

import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

import { Db } from '../core/database/index.ts';

const sqliteTable = () => 1;

const object = { sqliteTable };

`,
      'packages/server/test/raw.test.ts': "import { Database as Raw } from 'bun:sqlite';\n",
      'packages/server/src/driver.ts':
        "export { drizzle as create } from 'drizzle-orm/bun-sqlite';\n",
      'packages/server/src/migrator.ts': "export * from 'drizzle-orm/bun-sqlite/migrator';\n",
      'packages/server/src/schema.ts':
        "import { sqliteTable as table } from 'drizzle-orm/sqlite-core';\n",
      'packages/server/src/core/database/not-schema.ts':
        "export { sqliteTableCreator } from 'drizzle-orm/sqlite-core';\n",
      'packages/server/src/namespace.ts':
        "import * as core from 'drizzle-orm/sqlite-core';\ncore.sqliteView('v');\n",
      'packages/server/src/dynamic.ts':
        "const core = import('drizzle-orm/sqlite-core');\nconst db = import('bun:sqlite');\n",
      'packages/server/src/reexport.ts': "export * from 'drizzle-orm/sqlite-core';\n"
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => [filename.split(/\/(?:apps|packages)\//)[1], message])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  ).toStrictEqual(
    [
      [
        'server/src/core/database/turso.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/core-migrate.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/driver.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/dynamic.ts',
        'Raw SQLite drivers belong in packages/server/src/core/database/sqlite-runtime.ts.'
      ],
      [
        'server/src/dynamic.ts',
        'SQLite schema factories belong in packages/server/src/core/database/schema/.'
      ],
      [
        'server/src/migrator.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/namespace.ts',
        'SQLite schema factories belong in packages/server/src/core/database/schema/.'
      ],
      [
        'server/src/reexport.ts',
        'SQLite schema factories belong in packages/server/src/core/database/schema/.'
      ],
      [
        'server/src/schema.ts',
        'SQLite schema factories belong in packages/server/src/core/database/schema/.'
      ],
      [
        'server/test/raw.test.ts',
        'Raw SQLite drivers belong in packages/server/src/core/database/sqlite-runtime.ts.'
      ],
      [
        'server/src/core/database/db.ts',
        'Raw SQLite drivers belong in packages/server/src/core/database/sqlite-runtime.ts.'
      ],
      [
        'server/src/core/database/db.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/core/database/db.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/core/database/schema/namespace.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/core/database/schema/dynamic.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/core/database/schema/migrate.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ],
      [
        'server/src/core/database/schema/leak.ts',
        'SQLite schema factories belong in packages/server/src/core/database/schema/.'
      ],
      [
        'server/src/core/database/not-schema.ts',
        'SQLite schema factories belong in packages/server/src/core/database/schema/.'
      ]
    ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  );
});

test('owner reexports cannot evade ownership by preceding imports', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'database-ownership',
    {
      'packages/server/src/core/database/sqlite-runtime.ts': `import { Database as raw } from 'bun:sqlite';
export { raw };
export { Database } from 'bun:sqlite';
export * from 'bun:sqlite';
`,
      'packages/server/src/core/database/db.ts': `export { raw, driver, migrate };

import { Database as raw } from 'bun:sqlite';

import { drizzle as driver } from 'drizzle-orm/bun-sqlite';

import { migrateSync as migrate } from 'drizzle-orm/sqlite-core';

export type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';

export type { raw };

`,
      'packages/server/src/core/database/schema/example.ts': `export { table, makeView };

import { sqliteTable as table, sqliteView as makeView } from 'drizzle-orm/sqlite-core';

export type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

export type { table };

`
    },
    true
  );

  expect(
    diagnostics
      .map(({ filename, message }) => [filename.split(/\/(?:apps|packages)\//)[1], message])
      .sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  ).toStrictEqual(
    [
      [
        'server/src/core/database/db.ts',
        'Raw SQLite drivers belong in packages/server/src/core/database/sqlite-runtime.ts.'
      ],
      ...Array.from({ length: 3 }, () => [
        'server/src/core/database/sqlite-runtime.ts',
        'Raw SQLite drivers belong in packages/server/src/core/database/sqlite-runtime.ts.'
      ]),
      ...Array.from({ length: 2 }, () => [
        'server/src/core/database/db.ts',
        'SQLite connections and migrations belong in packages/server/src/core/database/db.ts.'
      ]),
      ...Array.from({ length: 2 }, () => [
        'server/src/core/database/schema/example.ts',
        'SQLite schema factories belong in packages/server/src/core/database/schema/.'
      ])
    ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
  );
});

test('snapshot machinery uses Db primitives without acquiring a second raw driver in runtime or storage', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'database-ownership', {
    'src/core/backups/raw-backup.store.ts': "import { backup as snapshot } from 'bun:sqlite';",
    'src/core/backups/restore.service.ts': "import * as driver from 'bun:sqlite';",
    'src/core/backups/backup-snapshots.store.ts':
      "import { Db } from '../database/index.ts'; Db.openSnapshot(path);"
  });

  assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
});

test('the metadata wrapper may construct tables without exposing raw factories', async ({
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule(
    { assert },
    'database-ownership',
    {
      'packages/server/src/core/database/table.ts':
        "import { sqliteTable, SQLiteTable } from 'drizzle-orm/sqlite-core';",
      'packages/server/src/core/database/schema-builder.ts':
        "export { integer, text } from 'drizzle-orm/sqlite-core';",
      'packages/server/src/core/database/unwrapped.ts':
        "import { sqliteTable } from 'drizzle-orm/sqlite-core';"
    },
    true
  );

  assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  assert.ok(diagnostics[0]?.filename.endsWith('/unwrapped.ts'));
});

test('the native voice fixture cache may acquire and hold its own file lock', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintRule({ assert }, 'database-ownership', {
    'tooling/testing/voice/cache-lock.ts': "import { Database } from 'bun:sqlite';",
    'tooling/testing/voice/other-lock.ts': "import { Database } from 'bun:sqlite';"
  });

  expect(diagnostics.map(({ filename }) => filename.split('/tooling/').at(-1))).toEqual([
    'testing/voice/other-lock.ts'
  ]);
});

test('only the SQLite runtime names the raw driver; the connection owner reaches it through Drizzle', async ({
  expect,
  assert: assertions
}) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintRule(
    { assert },
    'database-ownership',
    {
      'packages/server/src/core/database/sqlite-runtime.ts':
        "import { Database } from 'bun:sqlite';",
      'packages/server/src/core/database/db.ts': `import { Database } from 'bun:sqlite';

import { drizzle } from 'drizzle-orm/bun-sqlite';
`
    },
    true
  );

  expect(
    diagnostics.map(({ filename, message }) => [filename.split('/core/database/').at(-1), message])
  ).toEqual([
    ['db.ts', 'Raw SQLite drivers belong in packages/server/src/core/database/sqlite-runtime.ts.']
  ]);
});
