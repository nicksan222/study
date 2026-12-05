import { test } from '@study/testing';

import { lintRule } from '../test/utils.ts';

test.unit.stable(
  'feature repositories write owned tables and share membership rows',
  async ({ assert: assertions, expect }) => {
    const assert: test.Assert = assertions;
    const diagnostics = await lintRule({ assert }, 'feature-table-writes', {
      'src/projects/projects.repository.ts': `import * as schema from '../core/database/index.ts';
import type { Transaction } from '../core/database/database.service.ts';
export function write(tx: Transaction) {
  const { orm: database } = tx;
  database.update(schema.notes).set({ title: 'wrong feature' }).where(predicate).run();
  database.insert(schema.project_notes).values(link).run();
  database.select().from(schema.notes).all();
}
function other(db: { orm: any }) { db.orm.update(schema.notes).run(); }`,
      'src/materials/material-writes.repository.ts': `import { material_quiz_attempt_choices as choices, material_quiz_choices } from '../core/database/schema.ts';
import type { Transaction } from '../core/database/database.service.ts';
function save(tx: Transaction) {
  tx.orm.insert(material_quiz_choices).values(authored).run();
  tx.orm.delete(choices).where(predicate).run();
}`
    });

    expect(diagnostics.map(({ message }) => message).sort()).toEqual([
      'The materials feature cannot write material_quiz_attempt_choices.',
      'The projects feature cannot write notes.'
    ]);
  }
);
