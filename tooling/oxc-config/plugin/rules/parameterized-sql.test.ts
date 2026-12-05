import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'rejects dynamic sql.raw input in production while allowing constants and tests',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'parameterized-sql', {
      'src/bad.ts': "import { sql as query } from 'drizzle-orm'; query.raw(input);",
      'src/good.ts':
        "import { sql } from 'drizzle-orm'; sql.raw('SELECT 1'); function f(sql) { sql.raw(input); }",
      'src/fixture.test.ts': "import { sql as query } from 'drizzle-orm'; query.raw(input);"
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
  }
);

test.unit.stable(
  'parameterized-sql handles aliases and avoids unrelated bindings',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'parameterized-sql', {
      'src/bad.ts': `import { Db as Database } from './core/database/index.ts';
import { sql as query } from 'drizzle-orm';
const db = Database.open(':memory:');
db.exec('DELETE FROM items');
query.raw(\`SELECT \${input}\`);`,
      'src/good.ts':
        'const sql = { raw: value => value }; sql.raw(input); const db = { exec: value => value }; db.exec(input);'
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
  }
);

test.unit.stable(
  'constant database aliases do not permit connection-level SQL execution',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'parameterized-sql', {
      'src/notes/notes.repository.ts': `import type { Transaction } from '../core/database/database.service.ts';
export class NotesRepository {
  drop(tx: Transaction) { const db = tx;
    db.exec('DROP TABLE jobs');
  }
}`
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  }
);

test.unit.stable(
  'facade sql aliases and namespaces retain parameter binding checks',
  async ({ assert: assertions }) => {
    const assert: test.Assert = assertions;

    const diagnostics = await lintRule({ assert }, 'parameterized-sql', {
      'src/bad.ts': `import { sql as query } from './core/database/index.ts';
 import * as database from './core/database/index.ts';
 query.raw(input);
 database.sql.raw(input);
`,
      'src/good.ts': `import { sql as query } from './core/database/index.ts';
import * as database from './core/database/index.ts';
query.raw('SELECT 1');
database.sql.raw(\`SELECT 1\`);
function f(database, query) { database.sql.raw(input);
query.raw(input);
}`
    });

    assert.strictEqual(diagnostics.length, 2, JSON.stringify(diagnostics));
    assert.ok(diagnostics.every(({ filename }) => filename.endsWith('/src/bad.ts')));
  }
);

test.unit.stable(
  'database adapters forward raw execution only as the transaction capability',
  async ({ assert }) => {
    const diagnostics = await lintRule({ assert }, 'parameterized-sql', {
      'src/core/database/database.service.ts': `import type { DbTransaction } from './index.ts';
function capability(db: DbTransaction) {
  return { exec: (statement) => db.exec(statement), unsafe: (statement) => db.exec(statement) };
}`
    });

    assert.strictEqual(diagnostics.length, 1, JSON.stringify(diagnostics));
  }
);
