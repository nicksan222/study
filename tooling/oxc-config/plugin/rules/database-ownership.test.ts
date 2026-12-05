import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'database connection and schema factories stay with their owners',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'database-ownership',
      {
        'apps/server/src/core-migrate.ts':
          "import { migrateSync } from 'drizzle-orm/sqlite-core';\n",
        'apps/server/src/core/database/schema/namespace.ts':
          "import * as core from 'drizzle-orm/sqlite-core';\n",
        'apps/server/src/core/database/schema/dynamic.ts':
          "const core = import('drizzle-orm/sqlite-core');\n",
        'apps/server/src/core/database/schema/migrate.ts':
          "import { migrateSync } from 'drizzle-orm/sqlite-core';\n",
        'apps/server/src/core/database/schema/leak.ts':
          "import { sqliteTable as table } from 'drizzle-orm/sqlite-core';\nexport { table };\n",
        'apps/server/src/core/database/db.ts': `import { Database } from 'bun:sqlite';

export { Database };

export { migrateSync as expose } from 'drizzle-orm/sqlite-core';

import { migrateAsync as run } from 'drizzle-orm/sqlite-core';

export { run };

import { drizzle } from 'drizzle-orm/bun-sqlite';

import { migrate } from 'drizzle-orm/bun-sqlite/migrator';

`,
        'apps/server/src/core/database/schema/items.ts':
          "import { sqliteTable as table, sqliteView } from 'drizzle-orm/sqlite-core';\n",
        'apps/server/drizzle.config.ts': "import { defineConfig } from 'drizzle-kit';\n",
        'apps/server/src/good.ts': `import { eq, sql } from 'drizzle-orm';

import type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';

import type { AnySQLiteColumn } from 'drizzle-orm/sqlite-core';

import { Db } from '../core/database/index.ts';

const sqliteTable = () => 1;

const object = { sqliteTable };

`,
        'apps/server/test/raw.test.ts': "import { Database as Raw } from 'bun:sqlite';\n",
        'apps/server/src/driver.ts':
          "export { drizzle as create } from 'drizzle-orm/bun-sqlite';\n",
        'apps/server/src/migrator.ts': "export * from 'drizzle-orm/bun-sqlite/migrator';\n",
        'apps/server/src/schema.ts':
          "import { sqliteTable as table } from 'drizzle-orm/sqlite-core';\n",
        'apps/server/src/core/database/not-schema.ts':
          "export { sqliteTableCreator } from 'drizzle-orm/sqlite-core';\n",
        'apps/server/src/namespace.ts':
          "import * as core from 'drizzle-orm/sqlite-core';\ncore.sqliteView('v');\n",
        'apps/server/src/dynamic.ts':
          "const core = import('drizzle-orm/sqlite-core');\nconst db = import('bun:sqlite');\n",
        'apps/server/src/reexport.ts': "export * from 'drizzle-orm/sqlite-core';\n"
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
          'server/src/core-migrate.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/driver.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/dynamic.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/dynamic.ts',
          'SQLite schema factories belong in apps/server/src/core/database/schema/.'
        ],
        [
          'server/src/migrator.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/namespace.ts',
          'SQLite schema factories belong in apps/server/src/core/database/schema/.'
        ],
        [
          'server/src/reexport.ts',
          'SQLite schema factories belong in apps/server/src/core/database/schema/.'
        ],
        [
          'server/src/schema.ts',
          'SQLite schema factories belong in apps/server/src/core/database/schema/.'
        ],
        [
          'server/test/raw.test.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/core/database/db.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/core/database/db.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/core/database/db.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/core/database/schema/namespace.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/core/database/schema/dynamic.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/core/database/schema/migrate.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ],
        [
          'server/src/core/database/schema/leak.ts',
          'SQLite schema factories belong in apps/server/src/core/database/schema/.'
        ],
        [
          'server/src/core/database/not-schema.ts',
          'SQLite schema factories belong in apps/server/src/core/database/schema/.'
        ]
      ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    );
  }
);

test.unit.stable(
  'owner reexports cannot evade ownership by preceding imports',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'database-ownership',
      {
        'apps/server/src/core/database/db.ts': `export { raw, driver, migrate };

import { Database as raw } from 'bun:sqlite';

import { drizzle as driver } from 'drizzle-orm/bun-sqlite';

import { migrateSync as migrate } from 'drizzle-orm/sqlite-core';

export type { SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';

export type { raw };

`,
        'apps/server/src/core/database/schema/example.ts': `export { table, makeView };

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
        ...Array.from({ length: 3 }, () => [
          'server/src/core/database/db.ts',
          'SQLite connections and migrations belong in apps/server/src/core/database/db.ts.'
        ]),
        ...Array.from({ length: 2 }, () => [
          'server/src/core/database/schema/example.ts',
          'SQLite schema factories belong in apps/server/src/core/database/schema/.'
        ])
      ].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b)))
    );
  }
);

test.unit.stable(
  'snapshot machinery uses Db primitives without acquiring a second raw driver in runtime or storage',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'database-ownership', {
      'src/core/backups/raw-backup.store.ts': "import { backup as snapshot } from 'bun:sqlite';",
      'src/core/backups/restore.service.ts': "import * as driver from 'bun:sqlite';",
      'src/core/backups/backup-snapshots.store.ts':
        "import { Db } from '../database/index.ts'; Db.openSnapshot(path);"
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'the metadata wrapper may construct tables without exposing raw factories',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule(
      { assert },
      'database-ownership',
      {
        'apps/server/src/core/database/table.ts':
          "import { sqliteTable, SQLiteTable } from 'drizzle-orm/sqlite-core';",
        'apps/server/src/core/database/schema-builder.ts':
          "export { integer, text } from 'drizzle-orm/sqlite-core';",
        'apps/server/src/core/database/unwrapped.ts':
          "import { sqliteTable } from 'drizzle-orm/sqlite-core';"
      },
      true
    );

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics[0]?.filename.endsWith('/unwrapped.ts'));
  }
);

test.unit.stable(
  'the native voice fixture cache may acquire and hold its own file lock',
  async ({ expect, assert: assertions }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule({ assert }, 'database-ownership', {
      'tooling/testing/voice/cache-lock.ts': "import { Database } from 'bun:sqlite';",
      'tooling/testing/voice/other-lock.ts': "import { Database } from 'bun:sqlite';"
    });

    expect(diagnostics.map(({ filename }) => filename.split('/tooling/').at(-1))).toEqual([
      'testing/voice/other-lock.ts'
    ]);
  }
);
