import { test } from '@study/tooling/testing/unit';
import type { UnitAssert } from '@study/tooling/testing/unit';

import { lintRule } from '../test/utils.ts';

test.for([
  [
    'requires SQL null checks to use IS NULL semantics',
    {
      'src/bad.ts': "import { eq } from './core/database/index.ts'; eq(items.id, null);"
    },
    1
  ],
  [
    'recognizes aliases and ignores quoted or commented SQL and shadowed names',
    {
      'src/bad.ts': `import { eq as equal, sql as query } from './core/database/index.ts';
import * as d from 'drizzle-orm';
const alias = equal;
alias(col, null);
d.ne(col, null);
query\`x <> NULL\`;
d.sql\`NULL = x\`;`,
      'src/good.ts': `import { eq, sql } from './core/database/index.ts';
 eq(col, value);
 sql\`x IS NULL AND y = 'NULL' /* z != NULL */\`;
 function f(eq, sql) { eq(col, null);
 sql\`x = NULL\`;
 }`,
      'src/example.test.ts': "import { eq } from './core/database/index.ts'; eq(col, null);"
    },
    4
  ],
  [
    'NULL assignments are valid while comparisons in WHERE and assignment expressions fail',
    {
      'src/domains/projects/store.ts': `import { sql } from '../../core/database/index.ts';
sql\`UPDATE projects SET error=NULL, title=NULL WHERE id=1\`;
sql\`INSERT INTO projects VALUES(1) ON CONFLICT(id) DO UPDATE SET error=NULL\`;
sql\`UPDATE projects SET title=CASE WHEN previous=NULL THEN 'a' END WHERE id=1\`;
sql\`UPDATE projects SET error=NULL WHERE title=NULL\`;
sql\`SELECT id FROM projects WHERE NULL = title\`;`
    },
    3
  ]
] as const)('%s', async ([, files, count], { assert: assertions }) => {
  const assert: UnitAssert = assertions;

  const diagnostics = await lintRule({ assert }, 'sql-null-comparison', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
