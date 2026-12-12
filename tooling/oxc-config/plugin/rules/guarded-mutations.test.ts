import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule, lintRulePaths } from '../test/utils.ts';

test('requires a predicate when where receives void', async ({ assert, expect }) => {
  const path = 'packages/server/src/notes/unguarded.repository.ts';

  expect(
    await lintRulePaths({ assert }, 'guarded-mutations', {
      [path]: `import type { Transaction } from '../core/database/database.service.ts';
function clear(tx: Transaction) { tx.orm.delete(items).where(void 0).run(); }`
    })
  ).toStrictEqual([path]);
});

test('accepts a predicate bound to a parameter named undefined', async ({ assert, expect }) => {
  expect(
    await lintRulePaths({ assert }, 'guarded-mutations', {
      'packages/server/src/notes/guarded.repository.ts': `import type { Transaction } from '../core/database/database.service.ts';
import type { SQL } from 'drizzle-orm';
function clear(tx: Transaction, undefined: SQL) { tx.orm.delete(items).where(undefined).run(); }`
    })
  ).toStrictEqual([]);
});

test.for([
  [
    'requires destructive database mutations to have a guard',
    {
      'src/bad.ts':
        "import type { Db } from './core/database/index.ts'; function f(db: Db) { db.orm.delete(items).run(); }"
    },
    1
  ],
  [
    'guards executed mutations and top-level SQL predicates',
    {
      'src/bad.ts': `import type { Db } from './core/database/index.ts';
import { sql as q } from './core/database/index.ts';
function f(db: Db) { const b = db.orm.update(items).set({});
b.run();
db.orm.delete(items).where(undefined).run();
q\`WITH c AS (SELECT * FROM x WHERE id = 1) DELETE FROM items\`;
q\`UPDATE items SET x = 'WHERE' /* WHERE */\`;
}`,
      'src/good.ts': `import type { Db } from './core/database/index.ts';
import * as d from './core/database/index.ts';
function f(db: Db, other) { db.orm.delete(items).where(eq(items.id, id)).run();
other.orm.delete(items).run();
d.sql\`UPDATE items SET x = 1 WHERE id = 2\`;
function g(d) { d.sql\`DELETE FROM x\`;
} }`
    },
    4
  ],
  [
    'upserts stay targeted while trivial predicates and later unguarded statements fail',
    {
      'src/settings/settings.repository.ts': `import { sql } from '../core/database/index.ts';
sql\`INSERT INTO prefs VALUES (1) ON CONFLICT(id) DO UPDATE SET value=1\`;
sql\`PRAGMA journal_mode = DELETE\`;
sql\`DELETE FROM prefs WHERE 1=1\`;
sql\`UPDATE prefs SET value=1 WHERE id=1; DELETE FROM prefs\`;`,
      'src/projects/projects.repository.ts': `import { sql } from '../core/database/index.ts';
import type { Transaction } from '../core/database/database.service.ts';
function f(tx: Transaction) { tx.orm.delete(table).where(sql\`1 = 1\`).run();
tx.orm.delete(table).where(sql\`id=1\`).run();
}`
    },
    3
  ],
  [
    'unconditional OR branches fail while a false conjunct does not become a tautology',
    {
      'src/projects/projects.repository.ts': `import {sql} from '../core/database/index.ts';
sql\`DELETE FROM projects WHERE 1=1 OR id=2\`;
sql\`DELETE FROM projects WHERE id=2 OR (TRUE)\`;
sql\`DELETE FROM projects WHERE (1=1 OR id=2) AND active=1\`;
sql\`DELETE FROM projects WHERE (1=1) OR (id=2)\`;`
    },
    3
  ],
  [
    'recognizes injected database services and transaction parameters while respecting shadowed names',
    {
      'src/notes/notes.repository.ts': `import type { Transaction } from '../core/database/database.service.ts';
export class NotesRepository {
  clear(tx: Transaction) { const alias = tx; alias.orm.delete(items).run(); function nested(tx) { tx.orm.delete(items).run(); } }
}`,
      'src/notes/notes.service.ts': `import { DatabaseService } from '../core/database/database.service.ts';
export class NotesService {
  constructor(private readonly database: DatabaseService) {}
  clear() { this.database.transaction([], (tx) => { tx.orm.delete(items).run(); }); }
}`
    },
    2
  ],
  [
    'follows a destructured Drizzle handle from the injected transaction',
    {
      'src/notes/notes.repository.ts': `import type { Transaction } from '../core/database/database.service.ts';
export function clear(tx: Transaction) {
  const { orm: database } = tx;
  database.delete(items).run();
  database.delete(items).where(eq(items.id, id)).run();
}
export function clearParameter({ orm: db }: Transaction) { db.delete(items).run(); }
export function other(resource: { orm: any }) {
  const { orm: database } = resource;
  database.delete(items).run();
}`
    },
    2
  ],
  [
    'tracks aliased and namespace transaction types',
    {
      'src/notes/notes.repository.ts': `import type * as Database from '../core/database/database.service.ts';
type Tx = Database.Transaction;
export function clear(tx: Tx) { tx.orm.delete(items).run(); }
export function shadow(Database: { orm: any }) { Database.orm.delete(items).run(); }`
    },
    1
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'guarded-mutations', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
