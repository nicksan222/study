import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

const projectedColumns = Array.from({ length: 24 }, (_, index) => `c${index}: notes.id`).join(', ');

const caseArms = Array.from({ length: 34 }, (_, index) => `WHEN id = ${index} THEN 'note'`).join(
  '\n'
);

const sqlColumns = Array.from({ length: 80 }, (_, index) => `c${index}`).join(', ');

test.for([
  [
    'flags a dense builder even when it fits on one line',
    {
      'src/notes/notes.repository.ts': `
        import type { Transaction } from '../core/database/database.service.ts';
        function rows(tx: Transaction) {
          return tx.orm.select({ ${projectedColumns} }).from(notes).all().map(row => row.c0);
        }
      `
    },
    1
  ],
  [
    'flags a long inline projection even with few TypeScript tokens',
    {
      'src/notes/notes.repository.ts': `
        import type { Transaction } from '../core/database/database.service.ts';
        import { sql } from 'drizzle-orm';
        function rows(tx: Transaction) {
          return tx.orm.select({ preview: sql\`CASE
            ${caseArms}
            ELSE 'other' END\` }).from(notes).all();
        }
      `
    },
    1
  ],
  [
    'flags large SQL statements including CTEs passed to an ORM method',
    {
      'src/notes/notes.repository.ts': `
        import type { Transaction } from '../core/database/database.service.ts';
        import { sql as statement } from 'drizzle-orm';
        function rows(tx: Transaction) {
          return tx.orm.get(statement\`WITH recent AS (SELECT id FROM notes)
            SELECT ${sqlColumns} FROM recent\`);
        }
      `
    },
    1
  ],
  [
    'allows named query parts and ignores unrelated builders and result transforms',
    {
      'src/notes/notes.repository.ts': `
        import type { Transaction } from '../core/database/database.service.ts';
        function rows(tx: Transaction, unrelated) {
          const columns = { ${projectedColumns} };
          unrelated.orm.select({ ${projectedColumns} }).from(notes).all();
          return tx.orm.select(columns).from(notes).all().map(() => ({ ${projectedColumns} }));
        }
      `
    },
    0
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;
  const diagnostics = await lintRule({ assert }, 'readable-query', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
