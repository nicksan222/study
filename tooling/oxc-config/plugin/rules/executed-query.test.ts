import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test.for([
  [
    'requires database query builders to be executed',
    {
      'src/bad.ts':
        "import type { Db } from './core/database/index.ts'; function f(db: Db) { db.orm.select().from(items); }"
    },
    1
  ],
  [
    'flags discarded query builders on typed database owners',
    {
      'src/notes/notes.repository.ts': `import type { Transaction as Tx } from '../core/database/database.service.ts';
export class NotesRepository {
  remove(tx: Tx) { const orm = tx.orm;
    orm.select().from(items);
    const query = tx.orm.delete(items);
    query.where(pred);
  }
}`,
      'src/good.ts': `import type { Db } from './core/database/index.ts';
function f(db: Db, other) { const q = db.orm.select();
db.orm.select().all();
other.orm.select();
db.orm.run(sql);
return db.orm.select();
}`
    },
    2
  ],
  [
    'service transaction callbacks must execute discarded builders',
    {
      'src/notes/notes.service.ts': `import { DatabaseService } from '../core/database/database.service.ts';
export class NotesService {
  constructor(private readonly database: DatabaseService) {}
  list() {
    return this.database.read((tx) => { tx.orm.select().from(items); return tx.orm.select().from(items).all(); });
  }
}`
    },
    1
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'executed-query', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
