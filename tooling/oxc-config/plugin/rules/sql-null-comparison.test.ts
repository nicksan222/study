import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable.for([
  {
    name: 'requires SQL null checks to use IS NULL semantics',
    files: {
      'src/bad.ts': "import { eq } from '@study/db'; eq(items.id, null);"
    },
    count: 1
  },
  {
    name: 'recognizes aliases and ignores quoted or commented SQL and shadowed names',
    files: {
      'src/bad.ts': `import { eq as equal, sql as query } from '@study/db';
import * as d from 'drizzle-orm';
const alias = equal;
alias(col, null);
d.ne(col, null);
query\`x <> NULL\`;
d.sql\`NULL = x\`;`,
      'src/good.ts': `import { eq, sql } from '@study/db';
 eq(col, value);
 sql\`x IS NULL AND y = 'NULL' /* z != NULL */\`;
 function f(eq, sql) { eq(col, null);
 sql\`x = NULL\`;
 }`,
      'src/example.test.ts': "import { eq } from '@study/db'; eq(col, null);"
    },
    count: 4
  },
  {
    name: 'NULL assignments are valid while comparisons in WHERE and assignment expressions fail',
    files: {
      'src/domains/projects/store.ts': `import { sql } from '@study/db';
sql\`UPDATE projects SET error=NULL, title=NULL WHERE id=1\`;
sql\`INSERT INTO projects VALUES(1) ON CONFLICT(id) DO UPDATE SET error=NULL\`;
sql\`UPDATE projects SET title=CASE WHEN previous=NULL THEN 'a' END WHERE id=1\`;
sql\`UPDATE projects SET error=NULL WHERE title=NULL\`;
sql\`SELECT id FROM projects WHERE NULL = title\`;`
    },
    count: 3
  }
])('$name', async ({ files, count }, { assert: assertions }) => {
  const assert: test.Assert = assertions;

  const diagnostics = await lintRule({ assert }, 'sql-null-comparison', files);

  assert.strictEqual(diagnostics.length, count, JSON.stringify(diagnostics));
});
