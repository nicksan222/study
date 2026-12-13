import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

const service = `import { Injectable } from '@nestjs/common';

import { DatabaseService } from '../core/database/database.service.ts';
`;

test.for([
  [
    'live transactions allow async callbacks and reject detached Promise chains',
    {
      'packages/server/src/notes/notes.service.ts': `${service}
@Injectable()
export class NotesService {
  constructor(private readonly database: DatabaseService) {}
  late() { return this.database.transaction([], async (tx) => tx.orm); }
  deferred() { return this.database.read((tx) => Promise.resolve(tx.orm)); }
  chained() { return this.database.snapshot((tx) => { return fetch('x').then(() => tx); }); }
  saved() { return this.database.transaction([], (tx) => tx.orm); }
}
`,
      'packages/server/src/notes/notes.spec.ts': `${service}
class Fixture { constructor(private readonly database: DatabaseService) {}
  late() { return this.database.transaction([], async (tx) => tx.orm); } }
`
    },
    2
  ],
  [
    'typed parameters, aliases and named callbacks are recognized',
    {
      'packages/server/src/notes/notes.repository.ts': `import type { Transaction } from '../core/database/database.service.ts';
import { Db as Database } from '../core/database/index.ts';

export function nested(tx: Transaction) { return tx.transaction([], async (inner) => inner); }
const work = async () => 1;
function next() { return Promise.resolve(2); }
export function aliased(database: Database) { const db = database; db.transaction(work); db.transaction(next); }
const opened = Database.open(':memory:');
opened.transaction(() => new Promise((resolve) => resolve(1)));
`
    },
    3
  ],
  [
    'Core aliases retain injected, typed and opened database owners',
    {
      'packages/server/src/notes/notes.repository.ts': `import { DatabaseService } from '#core/database/database.service';
import type { Transaction } from '#core/database/database.service';
import { Db as Database } from '#core/database/index';
class NotesRepository {
  constructor(private readonly database: DatabaseService) {}
  run() { return this.database.transaction([], async (tx) => tx.orm); }
  nested(tx: Transaction) { return tx.read(async (inner) => inner); }
}
const opened = Database.open(':memory:');
opened.transaction(async () => 1);`
    },
    1
  ],
  [
    'unrelated owners and shadowed promises are ignored',
    {
      'packages/server/src/notes/notes.service.ts': `const other = { transaction: async (fn) => fn() };
other.transaction(async () => 1);
class Reader { constructor(private readonly reader: ReadableStreamDefaultReader) {}
  async next() { return this.reader.read(); } }
function f(Db) { const db = Db.open('path'); db.transaction(async () => 1); }
`
    },
    0
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'synchronous-transactions', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
