import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable.for([
  [
    'requires database query builders to be executed',
    {
      'src/bad.ts':
        "import type { Db } from '@study/db'; function f(db: Db) { db.orm.select().from(items); }"
    },
    1
  ],
  [
    'flags discarded query builders on typed database owners',
    {
      'src/bad.ts': `import type { ServerContext as C } from '#server/runtime/context';
function f(ctx: C) { const db = ctx.db;
db.orm.select().from(items);
const query = db.orm.delete(items);
query.where(pred);
}`,
      'src/good.ts': `import type { Db } from '@study/db';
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
    'store row methods must execute discarded builders',
    {
      'src/features/items/store/items.ts': `
      import type { StoreResources } from '#server/platform/definitions/define-store';
      export function makeItemRows({ db }: StoreResources) {
        return { items() { db.orm.select().from(items); return db.orm.select().from(items).all(); } };
      }
    `
    },
    1
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: test.Assert = assertions;

  const diagnostics = await lintRule({ assert }, 'executed-query', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
